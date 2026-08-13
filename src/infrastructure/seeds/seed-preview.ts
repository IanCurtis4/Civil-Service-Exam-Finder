import * as cheerio from 'cheerio';

import type {
  ApiSeed,
  ListingPageSeed,
  ManualSeed,
  RssSeed,
  SeedCandidate,
  SeedDefinition,
  SeedPreview,
  SitemapSeed,
} from '../../domain/seed.js';
import {
  ACCESS_POLICY_USER_AGENT,
  AccessPolicyHttpClient,
  type AccessPolicyAuditSink,
} from '../http/access-policy-client.js';
import type { DnsLookup, PinnedHttpRequester } from '../documents/safe-pdf.js';
import { isAllowedHost } from './seed-schema.js';

export const SEED_PREVIEW_USER_AGENT = ACCESS_POLICY_USER_AGENT;

export type SeedPreviewOptions = {
  requestFn?: PinnedHttpRequester;
  resolveHostname?: DnsLookup;
  timeoutMs?: number;
  userAgent?: string;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  createTimeoutSignal?: (milliseconds: number) => AbortSignal;
  audit?: AccessPolicyAuditSink;
  accessClient?: AccessPolicyHttpClient;
};

export class SeedPreviewError extends Error {}

export class SeedPreviewService {
  private readonly accessClient: AccessPolicyHttpClient;

  constructor(options: SeedPreviewOptions = {}) {
    this.accessClient =
      options.accessClient ??
      new AccessPolicyHttpClient({
        ...(options.requestFn === undefined ? {} : { requestFn: options.requestFn }),
        ...(options.resolveHostname === undefined
          ? {}
          : { resolveHostname: options.resolveHostname }),
        ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
        userAgent: options.userAgent ?? SEED_PREVIEW_USER_AGENT,
        ...(options.now === undefined ? {} : { now: options.now }),
        ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
        ...(options.createTimeoutSignal === undefined
          ? {}
          : { createTimeoutSignal: options.createTimeoutSignal }),
        ...(options.audit === undefined ? {} : { audit: options.audit }),
      });
  }

  async preview(seed: SeedDefinition): Promise<SeedPreview> {
    switch (seed.type) {
      case 'manual':
        return this.manual(seed);
      case 'listing_page':
        return this.listingPage(seed);
      case 'api':
        return this.api(seed);
      case 'rss':
        return this.rss(seed);
      case 'sitemap':
        return this.sitemap(seed);
    }
  }

  private manual(seed: ManualSeed): SeedPreview {
    return this.result(
      seed,
      [],
      seed.items.map((item) =>
        candidate(
          seed,
          item.title,
          item.url,
          item.date ?? null,
          item.documentUrls ?? [],
          item.contentHash,
        ),
      ),
      0,
      [],
    );
  }

  private async listingPage(seed: ListingPageSeed): Promise<SeedPreview> {
    const html = await this.fetchText(seed.startUrl, seed);
    const $ = cheerio.load(html);
    const candidates: SeedCandidate[] = [];
    let skippedCount = 0;
    $(seed.selectors.item).each((_, element) => {
      const item = $(element);
      const titleElement = selectItemOrDescendant(item, seed.selectors.title);
      const detailLinkElement = selectItemOrDescendant(item, seed.selectors.detailLink);
      const title = titleElement.text().replace(/\s+/g, ' ').trim();
      const link = detailLinkElement.attr('href');
      if (title === '' || link === undefined) {
        skippedCount += 1;
        return;
      }
      const url = resolveAllowedUrl(link, seed.startUrl, seed.allowedHosts);
      if (url === null) {
        skippedCount += 1;
        return;
      }
      const date =
        seed.selectors.date === undefined
          ? null
          : textOrNull(item.find(seed.selectors.date).first().text());
      const documentUrls =
        seed.selectors.documentLinks === undefined
          ? []
          : selectAllItemOrDescendants(item, seed.selectors.documentLinks)
              .toArray()
              .flatMap((document) => {
                const href = $(document).attr('href');
                const resolved =
                  href === undefined
                    ? null
                    : resolveAllowedUrl(href, seed.startUrl, seed.allowedHosts);
                return resolved === null ? [] : [resolved];
              });
      const itemCandidate = candidate(seed, title, url, date, documentUrls);
      if (
        isExcluded(seed, itemCandidate) ||
        (seed.includePatterns.length > 0 && itemCandidate.matchedIncludePatterns.length === 0)
      ) {
        skippedCount += 1;
        return;
      }
      candidates.push(itemCandidate);
    });
    return this.result(seed, [seed.startUrl], candidates, skippedCount, [
      `Prévia limitada a ${seed.maxPages} página(s) e profundidade ${seed.maxDepth}.`,
    ]);
  }

  private async api(seed: ApiSeed): Promise<SeedPreview> {
    const text = await this.fetchText(seed.endpointUrl, seed);
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new SeedPreviewError('Resposta da API não contém JSON válido.');
    }
    const items = Array.isArray(payload)
      ? payload
      : typeof payload === 'object' &&
          payload !== null &&
          Array.isArray((payload as { items?: unknown }).items)
        ? (payload as { items: unknown[] }).items
        : null;
    if (items === null)
      throw new SeedPreviewError('A API deve devolver uma lista ou o campo items.');
    const candidates = items.flatMap((item) => apiCandidate(seed, item));
    return this.result(seed, [seed.endpointUrl], candidates, items.length - candidates.length, []);
  }

  private async rss(seed: RssSeed): Promise<SeedPreview> {
    const xml = await this.fetchText(seed.feedUrl, seed);
    const $ = cheerio.load(xml, { xmlMode: true });
    const candidates = $('item, entry')
      .toArray()
      .flatMap((element) => {
        const item = $(element);
        const title = textOrNull(item.find('title').first().text());
        const href =
          item.find('link').first().attr('href') ?? textOrNull(item.find('link').first().text());
        if (title === null || href === null) return [];
        const url = resolveAllowedUrl(href, seed.feedUrl, seed.allowedHosts);
        return url === null
          ? []
          : [
              candidate(
                seed,
                title,
                url,
                textOrNull(item.find('pubDate, updated, published').first().text()),
                [],
              ),
            ];
      });
    return this.result(seed, [seed.feedUrl], candidates, 0, []);
  }

  private async sitemap(seed: SitemapSeed): Promise<SeedPreview> {
    const xml = await this.fetchText(seed.sitemapUrl, seed);
    const $ = cheerio.load(xml, { xmlMode: true });
    const urls = $('url > loc')
      .toArray()
      .flatMap((element) => {
        const url = resolveAllowedUrl($(element).text().trim(), seed.sitemapUrl, seed.allowedHosts);
        return url === null ? [] : [url];
      });
    return this.result(
      seed,
      [seed.sitemapUrl],
      urls.map((url) => candidate(seed, url, url, null, [])),
      0,
      ['Sitemap gera candidatos leves; detalhes não são acessados nesta prévia.'],
    );
  }

  private async fetchText(
    seedUrl: string,
    seed: Exclude<SeedDefinition, ManualSeed>,
  ): Promise<string> {
    const scheduled = await this.accessClient.request(seedUrl, {
      resourceType: resourceTypeFor(seed),
      allowedHosts: seed.allowedHosts,
      headers: { accept: acceptedContentTypes(seed).join(',') },
      maxBytes: seed.maxResponseBytes,
      minIntervalMs: seed.minIntervalMs,
      concurrency: seed.concurrency,
    });
    try {
      const { response } = scheduled;
      if (!response.ok) throw new SeedPreviewError(`Fonte respondeu HTTP ${response.status}.`);
      this.assertExpectedContentType(response, acceptedContentTypes(seed));
      return await this.readTextWithLimit(
        response,
        seed.maxResponseBytes,
        'Resposta excede o limite configurado.',
      );
    } finally {
      await scheduled.release();
    }
  }

  private assertExpectedContentType(response: Response, acceptedTypes: readonly string[]): void {
    const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (contentType === undefined || !acceptedTypes.includes(contentType)) {
      throw new SeedPreviewError(
        'A resposta possui Content-Type não permitido para este adaptador.',
      );
    }
  }

  private async readTextWithLimit(
    response: Response,
    maxBytes: number,
    tooLargeMessage: string,
  ): Promise<string> {
    const rawContentLength = response.headers.get('content-length');
    const contentLength = rawContentLength === null ? null : Number(rawContentLength);
    if (contentLength !== null && Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new SeedPreviewError(tooLargeMessage);
    }
    const body = response.body;
    if (body === null) throw new SeedPreviewError('A resposta não possui corpo.');
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          throw new SeedPreviewError(tooLargeMessage);
        }
        chunks.push(value);
      }
    } catch (error) {
      await reader.cancel(error);
      throw error;
    } finally {
      reader.releaseLock();
    }
    const content = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      content.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(content);
  }

  private result(
    seed: SeedDefinition,
    fetchedUrls: string[],
    candidates: SeedCandidate[],
    skippedCount: number,
    warnings: string[],
  ): SeedPreview {
    return {
      seedId: seed.id,
      type: seed.type,
      dryRun: true,
      fetchedUrls,
      candidates,
      skippedCount,
      warnings,
    };
  }
}

function candidate(
  seed: SeedDefinition,
  title: string,
  url: string,
  date: string | null,
  documentUrls: string[],
  contentHash?: string,
): SeedCandidate {
  const content = `${title} ${url}`.toLocaleLowerCase('pt-BR');
  const includePatterns =
    'includePatterns' in seed
      ? seed.includePatterns.filter((pattern) =>
          content.includes(pattern.toLocaleLowerCase('pt-BR')),
        )
      : [];
  return {
    title,
    url,
    date,
    documentUrls,
    ...(contentHash === undefined ? {} : { contentHash: contentHash.toLowerCase() }),
    matchedIncludePatterns: includePatterns,
  };
}

function apiCandidate(seed: ApiSeed, value: unknown): SeedCandidate[] {
  if (typeof value !== 'object' || value === null) return [];
  const item = value as {
    title?: unknown;
    url?: unknown;
    date?: unknown;
    documentUrls?: unknown;
    contentHash?: unknown;
  };
  if (typeof item.title !== 'string' || typeof item.url !== 'string') return [];
  const url = resolveAllowedUrl(item.url, seed.endpointUrl, seed.allowedHosts);
  if (url === null) return [];
  const documentUrls = Array.isArray(item.documentUrls)
    ? item.documentUrls.flatMap((url) =>
        typeof url === 'string'
          ? (resolveAllowedUrl(url, seed.endpointUrl, seed.allowedHosts) ?? [])
          : [],
      )
    : [];
  return [
    candidate(
      seed,
      item.title,
      url,
      typeof item.date === 'string' ? item.date : null,
      documentUrls,
      typeof item.contentHash === 'string' && /^[a-fA-F0-9]{64}$/.test(item.contentHash)
        ? item.contentHash
        : undefined,
    ),
  ];
}

function acceptedContentTypes(seed: Exclude<SeedDefinition, ManualSeed>): readonly string[] {
  switch (seed.type) {
    case 'listing_page':
      return ['text/html', 'application/xhtml+xml'];
    case 'api':
      return ['application/json', 'application/ld+json'];
    case 'rss':
    case 'sitemap':
      return ['application/xml', 'text/xml', 'application/rss+xml', 'application/atom+xml'];
  }
}

function resourceTypeFor(seed: Exclude<SeedDefinition, ManualSeed>) {
  switch (seed.type) {
    case 'listing_page':
      return 'listing' as const;
    case 'api':
      return 'api' as const;
    case 'rss':
      return 'rss' as const;
    case 'sitemap':
      return 'sitemap' as const;
  }
}

function isExcluded(seed: ListingPageSeed, item: SeedCandidate): boolean {
  const content = `${item.title} ${item.url}`.toLocaleLowerCase('pt-BR');
  return seed.excludePatterns.some((pattern) =>
    content.includes(pattern.toLocaleLowerCase('pt-BR')),
  );
}

function resolveAllowedUrl(
  value: string,
  base: string,
  allowedHosts: readonly string[],
): string | null {
  try {
    const url = new URL(value, base);
    return (url.protocol === 'http:' || url.protocol === 'https:') &&
      isAllowedHost(url.href, allowedHosts)
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function textOrNull(value: string): string | null {
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized === '' ? null : normalized;
}

function selectItemOrDescendant(
  item: ReturnType<ReturnType<typeof cheerio.load>>,
  selector: string,
) {
  return item.is(selector) ? item : item.find(selector).first();
}

function selectAllItemOrDescendants(
  item: ReturnType<ReturnType<typeof cheerio.load>>,
  selector: string,
) {
  return item.is(selector) ? item : item.find(selector);
}
