import { createHash } from 'node:crypto';

import type { RegistrationStatus } from '../domain/catalog.js';
import type { DocumentInput } from '../domain/document.js';
import type { InterestProfile } from '../domain/interest-profile.js';
import type {
  CatalogRepository,
  DocumentRepository,
  InterestProfileRepository,
  SeedAutomationApprovalRepository,
  SeedRepository,
  SeedSyncRepository,
} from '../domain/repositories.js';
import type { SeedDefinition, SeedPreview, StoredSeed } from '../domain/seed.js';
import {
  emptySeedSyncCounters,
  type SeedSyncExecutionOutcome,
  type SeedSyncResult,
  type StoredSeedSyncCandidate,
} from '../domain/seed-sync.js';
import {
  createTargetPreview,
  type TargetPreviewCandidate,
  type TargetCandidateInput,
} from '../domain/targeting.js';
import { PdfSafetyError, type SavedPdf } from '../infrastructure/documents/safe-pdf.js';
import { AccessPolicyError } from '../infrastructure/http/access-policy-client.js';

const automatedSeedSourceId = 'authorized-seeds';

export type AuthorizedSeedDiscovery = {
  testDryRun(id: string): Promise<SeedPreview>;
};

export type AuthorizedSeedDocumentDownloader = {
  download(
    noticeId: string,
    url: string,
    options?: { allowedHosts?: readonly string[] },
  ): Promise<SavedPdf>;
  discard?(relativePath: string): Promise<void> | void;
};

export type AuthorizedSeedSyncOptions = {
  seedIds?: readonly string[];
  signal?: AbortSignal;
};

/**
 * Persists the three T24 stages independently: seed discovery, deterministic
 * targeting, then a guarded document download. Discovery never implies a
 * download; the profile must still hold an approval for every contributing
 * seed configuration.
 */
export class AuthorizedSeedSyncService {
  constructor(
    private readonly profiles: InterestProfileRepository,
    private readonly seeds: SeedRepository,
    private readonly approvals: SeedAutomationApprovalRepository,
    private readonly catalog: CatalogRepository,
    private readonly documents: DocumentRepository,
    private readonly syncs: SeedSyncRepository,
    private readonly discovery: AuthorizedSeedDiscovery,
    private readonly downloader: AuthorizedSeedDocumentDownloader,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async sync(
    profileName: string,
    options: AuthorizedSeedSyncOptions = {},
  ): Promise<SeedSyncResult> {
    const profile = this.profiles.findByName(profileName);
    if (profile === undefined) throw new Error(`Perfil nÃ£o encontrado: ${profileName}`);

    const selectedSeeds = this.selectSeeds(options.seedIds);
    const activeSeeds = selectedSeeds.filter((seed) => seed.state === 'active');
    const batchNow = this.now();
    const startedAt = batchNow.toISOString();
    const runId = this.syncs.start({
      profileId: profile.id,
      profileName: profile.name,
      startedAt,
      selectedSeedIds: selectedSeeds.map((seed) => seed.definition.id),
    });
    const counters = emptySeedSyncCounters(selectedSeeds.length, activeSeeds.length);
    const errors: string[] = [];
    const seedResults: SeedSyncResult['seedResults'] = [];
    const discovered: TargetCandidateInput[] = [];

    try {
      for (const seed of selectedSeeds) {
        options.signal?.throwIfAborted();
        const seedId = seed.definition.id;
        if (seed.state !== 'active') {
          const result = {
            seedId,
            state: seed.state,
            status: 'skipped' as const,
            discoveredCount: 0,
            errorCode: null,
            errorDetail: `Semente ${seed.state}; somente sementes active sÃ£o executadas.`,
          };
          seedResults.push(result);
          this.syncs.recordSeedResult({ runId, ...result, recordedAt: startedAt });
          continue;
        }

        try {
          const preview = await this.discovery.testDryRun(seedId);
          counters.discoveredCount += preview.candidates.length;
          const result = {
            seedId,
            state: this.seeds.findById(seedId)?.state ?? seed.state,
            status: 'succeeded' as const,
            discoveredCount: preview.candidates.length,
            errorCode: null,
            errorDetail: null,
          };
          seedResults.push(result);
          this.syncs.recordSeedResult({ runId, ...result, recordedAt: startedAt });
          discovered.push(...toTargetInputs(seed, preview));
        } catch (error) {
          const latest = this.seeds.findById(seedId) ?? seed;
          const blocked = latest.state === 'blocked_by_robots' || isPolicyBlock(error);
          const detail = errorMessage(error);
          const result = {
            seedId,
            state: latest.state,
            status: blocked ? ('blocked' as const) : ('failed' as const),
            discoveredCount: 0,
            errorCode: errorCode(error, blocked ? 'policy_blocked' : 'seed_preview_failed'),
            errorDetail: detail,
          };
          seedResults.push(result);
          this.syncs.recordSeedResult({ runId, ...result, recordedAt: startedAt });
          if (blocked) counters.blockedCount += 1;
          else counters.failedCount += 1;
          errors.push(`${seedId}: ${detail}`);
        }
      }

      const targeting = createTargetPreview(profile, discovered, batchNow);
      counters.candidateCount = targeting.candidates.length;
      counters.matchedCount = targeting.summary.matched;
      counters.uncertainCount = targeting.summary.uncertain;
      counters.rejectedCount = targeting.summary.rejected;
      this.catalog.upsertSource({
        id: automatedSeedSourceId,
        name: 'Sementes autorizadas',
        baseUrl: 'https://seeds.invalid/',
        createdAt: startedAt,
      });

      const resultCandidates: SeedSyncResult['candidates'] = [];
      for (const candidate of targeting.candidates) {
        options.signal?.throwIfAborted();
        const stored = this.persistCandidate(candidate, startedAt);
        const execution = await this.executeCandidate(profile, stored, candidate, options.signal);
        if (execution.authorized) counters.authorizedCount += 1;
        incrementOutcome(counters, execution.outcome);
        if (execution.errorDetail !== null)
          errors.push(`${candidate.canonicalUrl}: ${execution.errorDetail}`);
        this.syncs.recordRunCandidate({
          runId,
          candidateId: execution.candidate.id,
          candidate,
          outcome: execution.outcome,
          documentUrl: execution.documentUrl,
          failureCode: execution.failureCode,
          failureDetail: execution.errorDetail,
          recordedAt: startedAt,
        });
        resultCandidates.push({
          id: execution.candidate.id,
          noticeId: execution.candidate.noticeId,
          canonicalUrl: execution.candidate.canonicalUrl,
          title: candidate.title,
          classification: candidate.classification,
          proposedAction: candidate.proposedAction,
          sourceSeedIds: execution.candidate.sourceSeedIds,
          sourceSeedNames: execution.candidate.sourceSeedNames,
          lastExecutionOutcome: execution.outcome,
        });
      }

      const finishedAt = this.now().toISOString();
      const status =
        counters.failedCount > 0 || counters.blockedCount > 0 ? 'partial' : 'succeeded';
      this.syncs.finish({
        id: runId,
        status,
        finishedAt,
        counters,
        errorSummary: errors.length === 0 ? null : errors.join('\n'),
      });
      return {
        id: runId,
        profileName: profile.name,
        selectedSeedIds: selectedSeeds.map((seed) => seed.definition.id),
        status,
        startedAt,
        finishedAt,
        counters,
        candidates: resultCandidates,
        seedResults,
        errors,
      };
    } catch (error) {
      const detail = errorMessage(error);
      errors.push(detail);
      counters.failedCount += 1;
      const finishedAt = this.now().toISOString();
      const status = options.signal?.aborted === true ? 'partial' : 'failed';
      this.syncs.finish({
        id: runId,
        status,
        finishedAt,
        counters,
        errorSummary: errors.join('\n'),
      });
      return {
        id: runId,
        profileName: profile.name,
        selectedSeedIds: selectedSeeds.map((seed) => seed.definition.id),
        status,
        startedAt,
        finishedAt,
        counters,
        candidates: [],
        seedResults,
        errors,
      };
    }
  }

  private selectSeeds(seedIds: readonly string[] | undefined): StoredSeed[] {
    const all = this.seeds.list();
    if (seedIds === undefined || seedIds.length === 0) return all;
    const selected = new Map(all.map((seed) => [seed.definition.id, seed]));
    const unknown = [...new Set(seedIds)].filter((id) => !selected.has(id));
    if (unknown.length > 0) throw new Error(`Semente nÃ£o encontrada: ${unknown.join(', ')}`);
    return [...new Set(seedIds)].map((id) => selected.get(id)!);
  }

  private persistCandidate(candidate: TargetPreviewCandidate, timestamp: string) {
    const existing = this.syncs.findCandidate(candidate.canonicalUrl, candidate.contentHash);
    const id = existing?.id ?? candidateIdentifier(candidate.canonicalUrl);
    const noticeId = existing?.noticeId ?? `seed-${id}`;
    this.catalog.upsertNotice({
      id: noticeId,
      sourceId: automatedSeedSourceId,
      externalId: id,
      organization: candidate.sourceSeedNames.join(' | '),
      title: candidate.title,
      summary: `Candidato de semente: ${candidate.sourceSeedNames.join(', ')}`,
      educationLevel: null,
      vacanciesSalaryRaw: null,
      region: null,
      uf: null,
      registrationStart: null,
      registrationEnd: candidate.date,
      sourceOpenFlag: null,
      registrationStatus: candidate.deadlineStatus as RegistrationStatus,
      sourceArticleUrl: candidate.url,
      officialUrl: null,
      sourceUpdatedAt: null,
      firstSeenAt: timestamp,
      lastSeenAt: timestamp,
      rawJson: JSON.stringify({
        source: 'authorized-seeds',
        canonicalUrl: candidate.canonicalUrl,
        sourceSeeds: candidate.sourceSeeds,
      }),
      positions: [],
    });
    return this.syncs.upsertCandidate({ id, noticeId, candidate, recordedAt: timestamp });
  }

  private async executeCandidate(
    profile: InterestProfile,
    storedCandidate: StoredSeedSyncCandidate,
    candidate: TargetPreviewCandidate,
    signal: AbortSignal | undefined,
  ): Promise<{
    candidate: StoredSeedSyncCandidate;
    outcome: SeedSyncExecutionOutcome;
    authorized: boolean;
    documentUrl: string | null;
    failureCode: string | null;
    errorDetail: string | null;
  }> {
    if (candidate.classification === 'rejected') {
      return execution(storedCandidate, 'rejected');
    }
    if (candidate.classification === 'uncertain' || candidate.proposedAction === 'manual_review') {
      return execution(storedCandidate, 'manual_review');
    }
    if (candidate.proposedAction !== 'download' || candidate.documents.length !== 1) {
      return execution(storedCandidate, 'not_downloaded');
    }
    // The merged candidate is allowed only if every source that contributed
    // metadata or a document still has explicit approval for this profile.
    const authorized = storedCandidate.sourceSeedIds.every((seedId) =>
      this.approvals.hasAutomaticDownloadApproval(seedId, profile.id),
    );
    if (!authorized) return execution(storedCandidate, 'pending_authorization');

    const document = candidate.documents[0]!;
    const alreadyDownloaded = this.documents
      .listByNoticeId(storedCandidate.noticeId)
      .some(
        (stored) =>
          stored.status === 'downloaded' &&
          (stored.contentSha256 === storedCandidate.contentSha256 ||
            stored.originUrl === document.canonicalUrl ||
            stored.finalUrl === document.canonicalUrl),
      );
    if (alreadyDownloaded)
      return execution(storedCandidate, 'already_downloaded', true, document.canonicalUrl);

    signal?.throwIfAborted();
    const timestamp = this.now().toISOString();
    try {
      const downloadOptions: { allowedHosts?: readonly string[] } = {};
      const allowedHosts = allowedHostsFor(document.sourceSeedIds, this.seeds.list());
      if (allowedHosts !== undefined) downloadOptions.allowedHosts = allowedHosts;
      const saved = await this.downloader.download(
        storedCandidate.noticeId,
        document.canonicalUrl,
        downloadOptions,
      );
      const stored = this.documents.save(
        downloadedDocument(storedCandidate.noticeId, candidate, saved, timestamp),
      );
      const reconciliation = this.syncs.reconcileDownloadedCandidate(
        storedCandidate.id,
        saved.contentSha256,
        timestamp,
      );
      for (const relativePath of reconciliation.discardedFilePaths) {
        try {
          await this.downloader.discard?.(relativePath);
        } catch {
          // The transactional database reconciliation is already complete;
          // a later housekeeping pass can remove an unreferenced local copy.
        }
      }
      const outcome =
        reconciliation.hadDownloadedDocument || reconciliation.discardedFilePaths.length > 0
          ? 'already_downloaded'
          : stored.inserted || stored.transitioned
            ? 'downloaded'
            : 'already_downloaded';
      return execution(reconciliation.candidate, outcome, true, document.canonicalUrl);
    } catch (error) {
      const blocked = isPolicyBlock(error);
      const code = errorCode(error, 'seed_document_download_failed');
      const detail = errorMessage(error);
      this.documents.save(
        failedDocument(storedCandidate.noticeId, candidate, timestamp, code, detail, blocked),
      );
      return execution(
        storedCandidate,
        blocked ? 'blocked' : 'failed',
        true,
        document.canonicalUrl,
        code,
        detail,
      );
    }
  }
}

function toTargetInputs(seed: StoredSeed, preview: SeedPreview): TargetCandidateInput[] {
  return preview.candidates.map((candidate) => ({
    seedId: seed.definition.id,
    seedName: seed.definition.name,
    title: candidate.title,
    url: candidate.url,
    date: candidate.date,
    documentUrls: candidate.documentUrls,
    ...(candidate.contentHash === undefined ? {} : { contentHash: candidate.contentHash }),
  }));
}

function candidateIdentifier(canonicalUrl: string): string {
  return createHash('sha256').update(canonicalUrl).digest('hex');
}

function downloadedDocument(
  noticeId: string,
  candidate: TargetPreviewCandidate,
  saved: SavedPdf,
  timestamp: string,
): DocumentInput {
  const document = candidate.documents[0]!;
  return {
    noticeId,
    kind: document.kind,
    label: `Documento autorizado: ${candidate.title}`,
    originType: 'remote',
    originUrl: document.canonicalUrl,
    finalUrl: saved.finalUrl,
    originHost: saved.originHost,
    status: 'downloaded',
    failureCode: null,
    failureDetail: null,
    contentSha256: saved.contentSha256,
    filePath: saved.relativePath,
    mimeType: saved.mimeType,
    byteSize: saved.byteSize,
    discoveredAt: timestamp,
    downloadedAt: timestamp,
    lastAttemptAt: timestamp,
  };
}

function failedDocument(
  noticeId: string,
  candidate: TargetPreviewCandidate,
  timestamp: string,
  failureCode: string,
  failureDetail: string,
  blocked: boolean,
): DocumentInput {
  const document = candidate.documents[0]!;
  return {
    noticeId,
    kind: document.kind,
    label: `Documento autorizado: ${candidate.title}`,
    originType: 'remote',
    originUrl: document.canonicalUrl,
    finalUrl: null,
    originHost: hostnameOrNull(document.canonicalUrl),
    status: blocked ? 'rejected' : 'failed',
    failureCode,
    failureDetail,
    contentSha256: null,
    filePath: null,
    mimeType: null,
    byteSize: null,
    discoveredAt: timestamp,
    downloadedAt: null,
    lastAttemptAt: timestamp,
  };
}

function execution(
  candidate: StoredSeedSyncCandidate,
  outcome: SeedSyncExecutionOutcome,
  authorized = false,
  documentUrl: string | null = null,
  failureCode: string | null = null,
  errorDetail: string | null = null,
) {
  return { candidate, outcome, authorized, documentUrl, failureCode, errorDetail };
}

function allowedHostsFor(
  sourceSeedIds: readonly string[],
  seeds: readonly StoredSeed[],
): string[] | undefined {
  const byId = new Map(seeds.map((seed) => [seed.definition.id, seed.definition]));
  const restrictions = sourceSeedIds
    .map((id) => byId.get(id))
    .filter(
      (definition): definition is Exclude<SeedDefinition, { type: 'manual' }> =>
        definition !== undefined && definition.type !== 'manual',
    )
    .map((definition) => new Set(definition.allowedHosts.map((host) => host.toLowerCase())));
  if (restrictions.length === 0) return undefined;
  const [first, ...remaining] = restrictions;
  return [...first!].filter((host) => remaining.every((hosts) => hosts.has(host)));
}

function incrementOutcome(
  counters: ReturnType<typeof emptySeedSyncCounters>,
  outcome: SeedSyncExecutionOutcome,
): void {
  switch (outcome) {
    case 'downloaded':
      counters.downloadedCount += 1;
      return;
    case 'already_downloaded':
      counters.alreadyDownloadedCount += 1;
      return;
    case 'pending_authorization':
      counters.pendingAuthorizationCount += 1;
      return;
    case 'manual_review':
      counters.manualReviewCount += 1;
      return;
    case 'blocked':
      counters.blockedCount += 1;
      return;
    case 'failed':
      counters.failedCount += 1;
      return;
    case 'rejected':
    case 'not_downloaded':
      return;
  }
}

function isPolicyBlock(error: unknown): boolean {
  const code = errorCode(error, '');
  return [
    'invalid_url',
    'disallowed_url',
    'host_not_allowed',
    'private_host',
    'pci_protected_host',
    'robots_disallowed',
    'robots_unavailable',
    'redirect_limit',
  ].includes(code);
}

function errorCode(error: unknown, fallback: string): string {
  if (error instanceof PdfSafetyError || error instanceof AccessPolicyError) return error.code;
  return fallback;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hostnameOrNull(value: string): string | null {
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}
