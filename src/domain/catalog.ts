export const registrationStatuses = ['upcoming', 'open', 'closed', 'unknown'] as const;
export type RegistrationStatus = (typeof registrationStatuses)[number];

export const syncRunStatuses = ['running', 'succeeded', 'partial', 'failed'] as const;
export type SyncRunStatus = (typeof syncRunStatuses)[number];

export const documentStatuses = [
  'discovered',
  'downloaded',
  'pending_manual',
  'failed',
  'rejected',
] as const;
export type DocumentStatus = (typeof documentStatuses)[number];

export const documentKinds = ['edital', 'retificacao', 'anexo', 'unknown'] as const;
export type DocumentKind = (typeof documentKinds)[number];

export type SourceInput = {
  id: string;
  name: string;
  baseUrl: string;
  createdAt: string;
};

export type PositionInput = {
  name: string;
};

export type NoticeUpsertInput = {
  id?: string;
  sourceId: string;
  externalId: string;
  organization: string;
  title: string;
  summary: string | null;
  educationLevel: string | null;
  vacanciesSalaryRaw: string | null;
  region: string | null;
  uf: string | null;
  registrationStart: string | null;
  registrationEnd: string | null;
  sourceOpenFlag: boolean | null;
  registrationStatus: RegistrationStatus;
  sourceArticleUrl: string;
  officialUrl: string | null;
  sourceUpdatedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  rawJson: string;
  positions: readonly PositionInput[];
};

export type SyncRunStartInput = {
  id?: string;
  sourceId: string;
  startedAt: string;
  rawPayloadPath: string | null;
};

export type SyncRunFinishInput = {
  id: string;
  status: Exclude<SyncRunStatus, 'running'>;
  finishedAt: string;
  discoveredCount: number;
  savedCount: number;
  downloadedCount: number;
  failedCount: number;
  errorSummary: string | null;
};
