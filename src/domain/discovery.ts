import type { NoticeUpsertInput } from './catalog.js';

export type DiscoveryFailureCode = 'invalid_record' | 'persistence_error';

export type DiscoveryItemFailure = {
  itemIndex: number;
  externalId: string | null;
  code: DiscoveryFailureCode;
  message: string;
};

export type DiscoveryImportResult = {
  discoveredCount: number;
  savedCount: number;
  newCount: number;
  updatedCount: number;
  failedCount: number;
  noticeIds: string[];
  failures: DiscoveryItemFailure[];
};

export type DiscoveredNotice = {
  notice: NoticeUpsertInput;
};

export interface DiscoveryAdapter {
  listNotices(): Promise<unknown>;
}
