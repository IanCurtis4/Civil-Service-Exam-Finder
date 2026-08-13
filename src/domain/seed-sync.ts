import type { TargetPreviewCandidate } from './targeting.js';

export const seedSyncRunStatuses = ['running', 'succeeded', 'partial', 'failed'] as const;
export type SeedSyncRunStatus = (typeof seedSyncRunStatuses)[number];

export const seedSyncSeedStatuses = ['succeeded', 'blocked', 'failed', 'skipped'] as const;
export type SeedSyncSeedStatus = (typeof seedSyncSeedStatuses)[number];

export const seedSyncExecutionOutcomes = [
  'downloaded',
  'already_downloaded',
  'pending_authorization',
  'manual_review',
  'rejected',
  'not_downloaded',
  'blocked',
  'failed',
] as const;
export type SeedSyncExecutionOutcome = (typeof seedSyncExecutionOutcomes)[number];

export type SeedSyncCounters = {
  selectedSeedCount: number;
  activeSeedCount: number;
  discoveredCount: number;
  candidateCount: number;
  matchedCount: number;
  uncertainCount: number;
  rejectedCount: number;
  authorizedCount: number;
  downloadedCount: number;
  alreadyDownloadedCount: number;
  pendingAuthorizationCount: number;
  manualReviewCount: number;
  blockedCount: number;
  failedCount: number;
};

export type SeedSyncRunStartInput = {
  profileId: string;
  profileName: string;
  startedAt: string;
  selectedSeedIds: readonly string[];
};

export type SeedSyncRunFinishInput = {
  id: string;
  status: Exclude<SeedSyncRunStatus, 'running'>;
  finishedAt: string;
  counters: SeedSyncCounters;
  errorSummary: string | null;
};

export type StoredSeedSyncCandidate = {
  id: string;
  noticeId: string;
  canonicalUrl: string;
  contentSha256: string | null;
  title: string;
  url: string;
  date: string | null;
  classification: TargetPreviewCandidate['classification'];
  proposedAction: TargetPreviewCandidate['proposedAction'];
  evidence: TargetPreviewCandidate['evidence'];
  reasons: string[];
  sourceSeedIds: string[];
  sourceSeedNames: string[];
  lastExecutionOutcome: SeedSyncExecutionOutcome;
  createdAt: string;
  updatedAt: string;
};

export type SeedSyncCandidateUpsertInput = {
  id: string;
  noticeId: string;
  candidate: TargetPreviewCandidate;
  recordedAt: string;
};

/**
 * Result of reconciling a content hash discovered only after the download.
 * `discardedFilePaths` contains duplicate local copies no longer referenced
 * by a document after the database transaction commits.
 */
export type SeedSyncCandidateReconciliation = {
  candidate: StoredSeedSyncCandidate;
  hadDownloadedDocument: boolean;
  discardedFilePaths: string[];
};

export type SeedSyncRunCandidateInput = {
  runId: string;
  candidateId: string;
  candidate: TargetPreviewCandidate;
  outcome: SeedSyncExecutionOutcome;
  documentUrl: string | null;
  failureCode: string | null;
  failureDetail: string | null;
  recordedAt: string;
};

export type SeedSyncSeedResultInput = {
  runId: string;
  seedId: string;
  state: string;
  status: SeedSyncSeedStatus;
  discoveredCount: number;
  errorCode: string | null;
  errorDetail: string | null;
  recordedAt: string;
};

export type SeedSyncResult = {
  id: string;
  profileName: string;
  selectedSeedIds: string[];
  status: Exclude<SeedSyncRunStatus, 'running'>;
  startedAt: string;
  finishedAt: string;
  counters: SeedSyncCounters;
  candidates: Array<
    Pick<
      StoredSeedSyncCandidate,
      | 'id'
      | 'noticeId'
      | 'canonicalUrl'
      | 'title'
      | 'classification'
      | 'proposedAction'
      | 'sourceSeedIds'
      | 'sourceSeedNames'
      | 'lastExecutionOutcome'
    >
  >;
  seedResults: Array<Omit<SeedSyncSeedResultInput, 'runId' | 'recordedAt'>>;
  errors: string[];
};

export function emptySeedSyncCounters(
  selectedSeedCount: number,
  activeSeedCount: number,
): SeedSyncCounters {
  return {
    selectedSeedCount,
    activeSeedCount,
    discoveredCount: 0,
    candidateCount: 0,
    matchedCount: 0,
    uncertainCount: 0,
    rejectedCount: 0,
    authorizedCount: 0,
    downloadedCount: 0,
    alreadyDownloadedCount: 0,
    pendingAuthorizationCount: 0,
    manualReviewCount: 0,
    blockedCount: 0,
    failedCount: 0,
  };
}
