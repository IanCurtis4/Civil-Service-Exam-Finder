import type {
  NoticeUpsertInput,
  SourceInput,
  SyncRunFinishInput,
  SyncRunStartInput,
} from './catalog.js';
import type { ArticleSnapshotInput } from './article.js';
import type { DocumentInput, StoredDocument } from './document.js';
import type { DocumentTextExtractionInput, StoredDocumentTextExtraction } from './document-text.js';
import type { NoticeTagAssignment, StoredNoticeTag, TaggingInput } from './tag.js';
import type { InterestProfile, InterestProfileInput } from './interest-profile.js';
import type { SourceMetrics, SourceObservationInput } from './source-observability.js';
import type {
  SeedAutomationApproval,
  SeedDefinition,
  SeedState,
  StoredSeed,
  StoredSeedVersion,
} from './seed.js';
import type { AccessPolicyAuditInput } from './access-policy.js';
import type {
  SeedSyncCandidateUpsertInput,
  SeedSyncCandidateReconciliation,
  SeedSyncRunCandidateInput,
  SeedSyncRunFinishInput,
  SeedSyncRunStartInput,
  SeedSyncSeedResultInput,
  StoredSeedSyncCandidate,
} from './seed-sync.js';

export type DocumentSaveResult = {
  id: string;
  inserted: boolean;
  transitioned: boolean;
};

export type StoredPosition = {
  id: string;
  name: string;
  normalizedName: string;
};

export interface CatalogRepository {
  upsertSource(source: SourceInput): void;
  upsertNotice(input: NoticeUpsertInput): string;
  findNoticeIdBySourceExternalId(sourceId: string, externalId: string): string | undefined;
  listPositions(noticeId: string): StoredPosition[];
}

export interface SyncRunRepository {
  start(input: SyncRunStartInput): string;
  setRawPayloadPath(id: string, rawPayloadPath: string): void;
  finish(input: SyncRunFinishInput): void;
}

export interface SourceObservabilityRepository {
  record(input: SourceObservationInput): void;
  listMetrics(now: Date): SourceMetrics[];
}

export interface SeedRepository {
  save(
    definition: SeedDefinition,
    origin: string,
    state: SeedState,
    validatedAt: string,
    validationError: string | null,
  ): StoredSeed;
  findById(id: string): StoredSeed | undefined;
  list(): StoredSeed[];
  listVersions(id: string): StoredSeedVersion[];
  restoreVersion(id: string, versionNumber: number, updatedAt: string): StoredSeed;
  setState(id: string, state: SeedState, updatedAt: string): StoredSeed;
  approveAutomaticDownload(
    seedId: string,
    profileId: string,
    approvedAt: string,
  ): SeedAutomationApproval;
}

export interface AccessPolicyAuditRepository {
  record(input: AccessPolicyAuditInput): void;
}

export interface SeedAutomationApprovalRepository {
  hasAutomaticDownloadApproval(seedId: string, profileId: string): boolean;
}

export interface SeedSyncRepository {
  start(input: SeedSyncRunStartInput): string;
  finish(input: SeedSyncRunFinishInput): void;
  findCandidate(
    canonicalUrl: string,
    contentSha256: string | null,
  ): StoredSeedSyncCandidate | undefined;
  upsertCandidate(input: SeedSyncCandidateUpsertInput): StoredSeedSyncCandidate;
  reconcileDownloadedCandidate(
    candidateId: string,
    contentSha256: string,
    updatedAt: string,
  ): SeedSyncCandidateReconciliation;
  recordSeedResult(input: SeedSyncSeedResultInput): void;
  recordRunCandidate(input: SeedSyncRunCandidateInput): void;
}

export interface ArticleSnapshotRepository {
  save(snapshot: ArticleSnapshotInput): { id: string; inserted: boolean };
  listByNoticeId(noticeId: string): ArticleSnapshotInput[];
}

export interface DocumentRepository {
  save(document: DocumentInput): DocumentSaveResult;
  listByNoticeId(noticeId: string): StoredDocument[];
  listRetryable(): StoredDocument[];
  updateRetryAttempt(document: StoredDocument): void;
}

export interface DocumentTextExtractionRepository {
  listUnprocessedDownloadedDocuments(extractorVersion: string): StoredDocument[];
  listNeedsOcrDocuments(
    textExtractorVersion: string,
    ocrExtractorVersion: string,
  ): StoredDocument[];
  save(extraction: DocumentTextExtractionInput): void;
  findByDocumentId(
    documentId: string,
    extractorVersion: string,
  ): StoredDocumentTextExtraction | undefined;
}

export interface NoticeTagRepository {
  listTaggingInputs(): TaggingInput[];
  replaceRuleTags(noticeId: string, tags: readonly NoticeTagAssignment[]): void;
  listByNoticeId(noticeId: string): StoredNoticeTag[];
}

export interface InterestProfileRepository {
  save(input: InterestProfileInput, timestamp: string): InterestProfile;
  findByName(name: string): InterestProfile | undefined;
  list(): InterestProfile[];
  deleteByName(name: string): boolean;
}
