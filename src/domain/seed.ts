export const seedStates = ['active', 'invalid', 'blocked_by_robots', 'paused'] as const;
export type SeedState = (typeof seedStates)[number];

export type SeedCandidate = {
  title: string;
  url: string;
  date: string | null;
  documentUrls: string[];
  /** Hash informado pela fonte, sem baixar ou recalcular o conteudo. */
  contentHash?: string;
  matchedIncludePatterns: string[];
};

export type SeedPreview = {
  seedId: string;
  type: SeedDefinition['type'];
  dryRun: true;
  fetchedUrls: string[];
  candidates: SeedCandidate[];
  skippedCount: number;
  warnings: string[];
};

export type SeedRequestLimits = {
  allowedHosts: string[];
  maxResponseBytes: number;
  minIntervalMs: number;
  concurrency: number;
};

export type ListingPageSeed = SeedRequestLimits & {
  version: 'seed/v1';
  id: string;
  name: string;
  type: 'listing_page';
  startUrl: string;
  selectors: {
    item: string;
    title: string;
    detailLink: string;
    date?: string;
    documentLinks?: string;
  };
  includePatterns: string[];
  excludePatterns: string[];
  maxPages: number;
  maxDepth: number;
};

export type ApiSeed = SeedRequestLimits & {
  version: 'seed/v1';
  id: string;
  name: string;
  type: 'api';
  endpointUrl: string;
};

export type RssSeed = SeedRequestLimits & {
  version: 'seed/v1';
  id: string;
  name: string;
  type: 'rss';
  feedUrl: string;
};

export type SitemapSeed = SeedRequestLimits & {
  version: 'seed/v1';
  id: string;
  name: string;
  type: 'sitemap';
  sitemapUrl: string;
};

export type ManualSeed = {
  version: 'seed/v1';
  id: string;
  name: string;
  type: 'manual';
  items: Array<{
    title: string;
    url: string;
    date?: string;
    documentUrls?: string[];
    contentHash?: string;
  }>;
};

export type SeedDefinition = ListingPageSeed | ApiSeed | RssSeed | SitemapSeed | ManualSeed;

export type StoredSeed = {
  definition: SeedDefinition;
  origin: string;
  state: SeedState;
  lastValidatedAt: string | null;
  validationError: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Immutable configuration snapshot used by the seed editor history. */
export type StoredSeedVersion = {
  seedId: string;
  versionNumber: number;
  definition: SeedDefinition;
  origin: string;
  createdAt: string;
};

/** Explicit user approval; it does not itself trigger a network operation. */
export type SeedAutomationApproval = {
  seedId: string;
  profileId: string;
  approvedAt: string;
};
