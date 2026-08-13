import { randomUUID } from 'node:crypto';

import type { CapturePciArticleService } from './capture-pci-article.js';
import type { DocumentResolver } from './resolve-documents.js';
import {
  mapPciNotice,
  parsePciListing,
  PCI_SOURCE_BASE_URL,
  PCI_SOURCE_ID,
  PCI_SOURCE_NAME,
} from '../infrastructure/pci/discovery.js';
import type { RawSyncPayloadArchive } from '../infrastructure/storage/raw-sync-payload-archive.js';
import type { ImportPciDiscoveryService } from './import-pci-discovery.js';
import type {
  CatalogRepository,
  SourceObservabilityRepository,
  SyncRunRepository,
} from '../domain/repositories.js';
import type { DiscoveryAdapter } from '../domain/discovery.js';
import { matchesInterestProfile, type InterestProfile } from '../domain/interest-profile.js';

export type SyncPciOptions = {
  metadataOnly?: boolean;
  profile?: InterestProfile;
  signal?: AbortSignal;
};

export type SyncPciResult = {
  runId: string;
  status: 'succeeded' | 'partial' | 'failed';
  discoveredCount: number;
  savedCount: number;
  newCount: number;
  updatedCount: number;
  downloadedCount: number;
  pendingManualCount: number;
  eligibleCaptureCount: number;
  skippedCaptureCount: number;
  profileName: string | null;
  failedCount: number;
  rawPayloadPath: string | null;
  errorSummary: string | null;
};

type CaptureCandidate = {
  noticeId: string;
  articleUrl: string;
};

export class SyncPciService {
  constructor(
    private readonly catalog: CatalogRepository,
    private readonly syncRuns: SyncRunRepository,
    private readonly discovery: DiscoveryAdapter,
    private readonly importer: ImportPciDiscoveryService,
    private readonly payloadArchive: RawSyncPayloadArchive,
    private readonly capture: CapturePciArticleService,
    private readonly resolver: DocumentResolver,
    private readonly now: () => Date = () => new Date(),
    private readonly captureConcurrency = 2,
    private readonly observability?: SourceObservabilityRepository,
  ) {}

  async sync(options: SyncPciOptions = {}): Promise<SyncPciResult> {
    this.assertValidConcurrency();
    if (options.metadataOnly === true && options.profile !== undefined) {
      throw new Error('Não combine --metadata-only com um perfil seletivo.');
    }
    const batchNow = this.now();
    const startedAt = batchNow.toISOString();
    this.catalog.upsertSource({
      id: PCI_SOURCE_ID,
      name: PCI_SOURCE_NAME,
      baseUrl: PCI_SOURCE_BASE_URL,
      createdAt: startedAt,
    });
    const runId = this.syncRuns.start({
      id: randomUUID(),
      sourceId: PCI_SOURCE_ID,
      startedAt,
      rawPayloadPath: null,
    });

    let discoveredCount = 0;
    let savedCount = 0;
    let newCount = 0;
    let updatedCount = 0;
    let downloadedCount = 0;
    let pendingManualCount = 0;
    let eligibleCaptureCount = 0;
    let skippedCaptureCount = 0;
    let failedCount = 0;
    let rawPayloadPath: string | null = null;
    const errors: string[] = [];
    let status: SyncPciResult['status'] = 'succeeded';

    try {
      if (isAborted(options.signal)) {
        return this.finishCancelled(runId, startedAt, rawPayloadPath, errors);
      }
      const payload = await this.discovery.listNotices();
      rawPayloadPath = this.payloadArchive.archive(PCI_SOURCE_ID, payload);
      this.syncRuns.setRawPayloadPath(runId, rawPayloadPath);

      const imported = this.importer.import(payload, batchNow);
      discoveredCount = imported.discoveredCount;
      savedCount = imported.savedCount;
      newCount = imported.newCount;
      updatedCount = imported.updatedCount;
      failedCount = imported.failedCount;
      errors.push(...imported.failures.map((failure) => failure.message));
      this.observability?.record({
        sourceId: PCI_SOURCE_ID,
        observedAt: startedAt,
        discoveredCount: imported.discoveredCount,
        parsedCount:
          imported.discoveredCount -
          imported.failures.filter((failure) => failure.code === 'invalid_record').length,
        parserFailureCount: imported.failures.filter((failure) => failure.code === 'invalid_record')
          .length,
        savedCount: imported.savedCount,
      });

      if (options.metadataOnly !== true && !isAborted(options.signal)) {
        const candidates = this.captureCandidates(payload, batchNow, options.profile);
        eligibleCaptureCount = candidates.length;
        skippedCaptureCount = savedCount - candidates.length;
        const result = await this.captureArticles(candidates, options.signal);
        downloadedCount += result.downloadedCount;
        pendingManualCount += result.pendingManualCount;
        failedCount += result.failedCount;
        errors.push(...result.errors);
        if (result.cancelled || isAborted(options.signal)) {
          errors.push('Sincronização interrompida por SIGINT.');
        }
      } else if (isAborted(options.signal)) {
        errors.push('Sincronização interrompida por SIGINT.');
      }

      status = errors.length === 0 && failedCount === 0 ? 'succeeded' : 'partial';
    } catch (error) {
      status = 'failed';
      failedCount += 1;
      errors.push(error instanceof Error ? error.message : String(error));
    }

    const errorSummary = summarizeErrors(errors);
    this.syncRuns.finish({
      id: runId,
      status,
      finishedAt: this.now().toISOString(),
      discoveredCount,
      savedCount,
      downloadedCount,
      failedCount,
      errorSummary,
    });
    return {
      runId,
      status,
      discoveredCount,
      savedCount,
      newCount,
      updatedCount,
      downloadedCount,
      pendingManualCount,
      eligibleCaptureCount,
      skippedCaptureCount,
      profileName: options.profile?.name ?? null,
      failedCount,
      rawPayloadPath,
      errorSummary,
    };
  }

  private finishCancelled(
    runId: string,
    startedAt: string,
    rawPayloadPath: string | null,
    errors: string[],
  ): SyncPciResult {
    const errorSummary = summarizeErrors([...errors, 'Sincronização interrompida por SIGINT.']);
    this.syncRuns.finish({
      id: runId,
      status: 'partial',
      finishedAt: this.now().toISOString(),
      discoveredCount: 0,
      savedCount: 0,
      downloadedCount: 0,
      failedCount: 0,
      errorSummary,
    });
    return {
      runId,
      status: 'partial',
      discoveredCount: 0,
      savedCount: 0,
      newCount: 0,
      updatedCount: 0,
      downloadedCount: 0,
      pendingManualCount: 0,
      eligibleCaptureCount: 0,
      skippedCaptureCount: 0,
      profileName: null,
      failedCount: 0,
      rawPayloadPath,
      errorSummary,
    };
  }

  private captureCandidates(
    payload: unknown,
    batchNow: Date,
    profile: InterestProfile | undefined,
  ): CaptureCandidate[] {
    const listing = parsePciListing(payload);
    const candidates = new Map<string, CaptureCandidate>();
    for (const item of listing.data) {
      try {
        const mapped = mapPciNotice(item, PCI_SOURCE_ID, batchNow.toISOString(), {
          now: () => batchNow,
        });
        if (profile !== undefined && !matchesInterestProfile(mapped.notice, profile)) continue;
        const noticeId = this.catalog.findNoticeIdBySourceExternalId(
          PCI_SOURCE_ID,
          mapped.notice.externalId,
        );
        if (noticeId !== undefined) {
          candidates.set(noticeId, { noticeId, articleUrl: mapped.notice.sourceArticleUrl });
        }
      } catch {
        // A falha já foi contabilizada pelo importador por item.
      }
    }
    return [...candidates.values()];
  }

  private async captureArticles(
    candidates: readonly CaptureCandidate[],
    signal: AbortSignal | undefined,
  ): Promise<{
    downloadedCount: number;
    pendingManualCount: number;
    failedCount: number;
    errors: string[];
    cancelled: boolean;
  }> {
    let nextIndex = 0;
    let downloadedCount = 0;
    let pendingManualCount = 0;
    let failedCount = 0;
    let cancelled = false;
    const errors: string[] = [];

    const worker = async () => {
      while (true) {
        if (isAborted(signal)) {
          cancelled = true;
          return;
        }
        const candidate = candidates[nextIndex++];
        if (candidate === undefined) return;
        try {
          const captured = await this.capture.capture(candidate.noticeId, candidate.articleUrl);
          const resolved = await this.resolver.resolve(candidate.noticeId, captured.parsed);
          downloadedCount += resolved.downloadedCount;
          pendingManualCount += resolved.pendingManualCount;
          failedCount += resolved.failedCount;
          errors.push(
            ...resolved.errors.map(
              (message) => `Documentos de ${candidate.articleUrl}: ${message}`,
            ),
          );
        } catch (error) {
          failedCount += 1;
          const message = error instanceof Error ? error.message : String(error);
          errors.push(`Captura de ${candidate.articleUrl}: ${message}`);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(this.captureConcurrency, candidates.length) }, worker),
    );
    return { downloadedCount, pendingManualCount, failedCount, errors, cancelled };
  }

  private assertValidConcurrency(): void {
    if (!Number.isInteger(this.captureConcurrency) || this.captureConcurrency < 1) {
      throw new Error('A concorrência de captura deve ser um inteiro maior que zero.');
    }
  }
}

function summarizeErrors(errors: readonly string[]): string | null {
  if (errors.length === 0) return null;
  const summary = errors.slice(0, 5).join(' | ');
  return summary.length <= 1_000 ? summary : `${summary.slice(0, 997)}...`;
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}
