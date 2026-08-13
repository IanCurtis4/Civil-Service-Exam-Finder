import * as cheerio from 'cheerio';
import { z } from 'zod';

import type { SeedDefinition } from '../../domain/seed.js';

const idSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{1,62}$/);
const httpUrlSchema = z.url().refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === 'http:' || protocol === 'https:';
}, 'URL deve usar HTTP ou HTTPS.');
const hostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9.-]+$/);
const selectorSchema = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .refine(
    (value) => !/[{};]/.test(value) && !/\bscript\b/i.test(value),
    'Seletores aceitam somente CSS declarativo simples.',
  )
  .refine(isValidCssSelector, 'Seletor CSS malformado.');
const patternSchema = z.string().trim().min(1).max(160);
const limitsSchema = z
  .object({
    allowedHosts: z
      .array(hostSchema)
      .min(1)
      .max(20)
      .transform((hosts) => [...new Set(hosts)]),
    maxResponseBytes: z.number().int().min(1_024).max(2_000_000),
    minIntervalMs: z.number().int().min(0).max(60_000),
    concurrency: z.number().int().min(1).max(4),
  })
  .strict();
const baseSchema = z
  .object({ version: z.literal('seed/v1'), id: idSchema, name: z.string().trim().min(1).max(160) })
  .strict();

const listingPageSchema = baseSchema
  .extend({
    type: z.literal('listing_page'),
    startUrl: httpUrlSchema,
    selectors: z
      .object({
        item: selectorSchema,
        title: selectorSchema,
        detailLink: selectorSchema,
        date: selectorSchema.optional(),
        documentLinks: selectorSchema.optional(),
      })
      .strict(),
    includePatterns: z.array(patternSchema).max(30),
    excludePatterns: z.array(patternSchema).max(30),
    maxPages: z.number().int().min(1).max(10),
    maxDepth: z.number().int().min(0).max(2),
  })
  .extend(limitsSchema.shape)
  .superRefine((value, context) => {
    if (!isAllowedHost(value.startUrl, value.allowedHosts)) {
      context.addIssue({
        code: 'custom',
        path: ['startUrl'],
        message: 'Host inicial deve estar na allowlist.',
      });
    }
  });

const apiSchema = baseSchema
  .extend({ type: z.literal('api'), endpointUrl: httpUrlSchema })
  .extend(limitsSchema.shape)
  .superRefine((value, context) => {
    if (!isAllowedHost(value.endpointUrl, value.allowedHosts))
      context.addIssue({
        code: 'custom',
        path: ['endpointUrl'],
        message: 'Host da API deve estar na allowlist.',
      });
  });
const rssSchema = baseSchema
  .extend({ type: z.literal('rss'), feedUrl: httpUrlSchema })
  .extend(limitsSchema.shape)
  .superRefine((value, context) => {
    if (!isAllowedHost(value.feedUrl, value.allowedHosts))
      context.addIssue({
        code: 'custom',
        path: ['feedUrl'],
        message: 'Host do feed deve estar na allowlist.',
      });
  });
const sitemapSchema = baseSchema
  .extend({ type: z.literal('sitemap'), sitemapUrl: httpUrlSchema })
  .extend(limitsSchema.shape)
  .superRefine((value, context) => {
    if (!isAllowedHost(value.sitemapUrl, value.allowedHosts))
      context.addIssue({
        code: 'custom',
        path: ['sitemapUrl'],
        message: 'Host do sitemap deve estar na allowlist.',
      });
  });
const manualSchema = baseSchema
  .extend({
    type: z.literal('manual'),
    items: z
      .array(
        z
          .object({
            title: z.string().trim().min(1),
            url: httpUrlSchema,
            date: z.string().trim().min(1).optional(),
            documentUrls: z.array(httpUrlSchema).max(20).optional(),
            contentHash: z
              .string()
              .regex(/^[a-fA-F0-9]{64}$/)
              .optional(),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict();

const schema = z.discriminatedUnion('type', [
  listingPageSchema,
  apiSchema,
  rssSchema,
  sitemapSchema,
  manualSchema,
]);

function isValidCssSelector(value: string): boolean {
  try {
    cheerio.load('<main></main>')(value);
    return true;
  } catch {
    return false;
  }
}

export function parseSeedDefinition(value: unknown): SeedDefinition {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`Semente inválida: ${z.prettifyError(result.error)}`);
  return result.data as SeedDefinition;
}

export function isAllowedHost(value: string, allowedHosts: readonly string[]): boolean {
  return allowedHosts.includes(new URL(value).hostname.toLowerCase());
}
