export const documentOriginTypes = ['remote', 'manual'] as const;
export type DocumentOriginType = (typeof documentOriginTypes)[number];

export type DocumentInput = {
  id?: string;
  noticeId: string;
  kind: 'edital' | 'retificacao' | 'anexo' | 'unknown';
  label: string;
  originType: DocumentOriginType;
  originUrl: string | null;
  finalUrl: string | null;
  originHost: string | null;
  status: 'discovered' | 'downloaded' | 'pending_manual' | 'failed' | 'rejected';
  failureCode: string | null;
  failureDetail: string | null;
  contentSha256: string | null;
  filePath: string | null;
  mimeType: string | null;
  byteSize: number | null;
  discoveredAt: string;
  downloadedAt: string | null;
  lastAttemptAt: string | null;
};

export type StoredDocument = DocumentInput & { id: string };
