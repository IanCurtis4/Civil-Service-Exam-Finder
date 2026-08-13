import type { ListingPageSeed } from '../../domain/seed.js';

/** Página anual de editais/chamadas consultada como piloto, em modo prévia. */
export const FAPERJ_ANNUAL_CALLS_URL = 'https://www.faperj.br/?id=28.5.7';

/**
 * Contract: the annual page publishes edital links directly in the main
 * .tamanho-fonte content. Each link is itself a lightweight candidate.
 * This remains preview-only until a human sample approves it.
 */
export const FAPERJ_ANNUAL_CALLS_SEED: ListingPageSeed = {
  version: 'seed/v1',
  id: 'faperj-editais-anuais',
  name: 'FAPERJ — lista anual de editais e chamadas',
  type: 'listing_page',
  startUrl: FAPERJ_ANNUAL_CALLS_URL,
  allowedHosts: ['www.faperj.br'],
  selectors: {
    item: 'div.tamanho-fonte a[href*="rp/downloads/"]',
    title: 'a[href*="rp/downloads/"]',
    detailLink: 'a[href*="rp/downloads/"]',
    documentLinks: 'a[href*="rp/downloads/"]',
  },
  includePatterns: ['edital faperj', 'chamada faperj'],
  excludePatterns: ['resultado', 'errata', 'retificação'],
  maxPages: 1,
  maxDepth: 0,
  minIntervalMs: 1_000,
  concurrency: 1,
  maxResponseBytes: 512_000,
};
