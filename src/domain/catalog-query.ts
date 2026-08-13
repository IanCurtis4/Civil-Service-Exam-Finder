import type { RegistrationStatus } from './catalog.js';
import type { StoredDocument } from './document.js';
import type { StoredPosition } from './repositories.js';
import type { StoredNoticeTag } from './tag.js';

export type CatalogListFilter = {
  uf: string | null;
  search: string | null;
  tagSlugs: readonly string[];
  educationLevel: string | null;
  deadlineAfter: string | null;
  deadlineBefore: string | null;
  hasPdf: boolean;
  sort: 'registration-end' | 'relevance';
};

export type CatalogNoticeSummary = {
  id: string;
  organization: string;
  title: string;
  uf: string | null;
  registrationStart: string | null;
  registrationStatus: RegistrationStatus;
  registrationEnd: string | null;
  sourceArticleUrl: string;
  lastSeenAt: string;
};

export type CatalogNoticeDetails = CatalogNoticeSummary & {
  source: { id: string; name: string; baseUrl: string };
  summary: string | null;
  educationLevel: string | null;
  vacanciesSalaryRaw: string | null;
  region: string | null;
  registrationStart: string | null;
  sourceOpenFlag: boolean | null;
  officialUrl: string | null;
  sourceUpdatedAt: string | null;
  firstSeenAt: string;
  positions: StoredPosition[];
  documents: StoredDocument[];
  tags: StoredNoticeTag[];
};

export interface CatalogQueryRepository {
  listNotices(filter: CatalogListFilter): CatalogNoticeSummary[];
  findNoticeById(id: string): CatalogNoticeDetails | undefined;
}
