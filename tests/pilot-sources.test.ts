import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PilotSourcesService } from '../src/application/pilot-sources.js';
import { calculatePilotPreviewMetrics } from '../src/domain/pilot-source.js';
import { SeedPreviewService } from '../src/infrastructure/seeds/seed-preview.js';
import { parseSeedDefinition } from '../src/infrastructure/seeds/seed-schema.js';

const faperjHtmlPath = fileURLToPath(
  new URL('./fixtures/pilots/faperj-annual-calls.html', import.meta.url),
);
const postgraduateHtmlPath = fileURLToPath(
  new URL('./fixtures/pilots/postgraduate-selection.html', import.meta.url),
);
const postgraduateSeedPath = fileURLToPath(
  new URL('./fixtures/seeds/v1/postgraduate-selection.json', import.meta.url),
);

const faperjHtml = readFileSync(faperjHtmlPath, 'utf8');

describe('source pilots', () => {
  it('uses the current robots policy before producing the FAPERJ annual-page preview', async () => {
    const requested: string[] = [];
    const service = new PilotSourcesService(
      new SeedPreviewService({
        resolveHostname: async () => ['8.8.8.8'],
        requestFn: async (url) => {
          requested.push(url.href);
          if (url.pathname === '/robots.txt') {
            return new Response('User-agent: *\nAllow: /', {
              headers: { 'content-type': 'text/plain' },
            });
          }
          return new Response(faperjHtml, { headers: { 'content-type': 'text/html' } });
        },
      }),
    );

    const result = await service.preview('faperj', [
      {
        url: 'https://www.faperj.br/rp/downloads/Edital_FAPERJ_01_2026.pdf',
        verdict: 'relevant',
      },
      {
        url: 'https://www.faperj.br/rp/downloads/Chamada_FAPERJ_Cooperacao_2026.pdf',
        verdict: 'false_positive',
      },
    ]);

    expect(requested).toEqual([
      'https://www.faperj.br/robots.txt',
      'https://www.faperj.br/?id=28.5.7',
    ]);
    expect(result).toMatchObject({
      status: 'ready',
      source: {
        id: 'faperj',
        mode: 'preview_only',
        robots: { enforcement: 'validated_at_execution' },
      },
      preview: {
        dryRun: true,
        fetchedUrls: ['https://www.faperj.br/?id=28.5.7'],
        skippedCount: 1,
      },
      metrics: {
        candidateCount: 2,
        reviewedCandidateCount: 2,
        confirmedCandidateCount: 1,
        falsePositiveCount: 1,
        candidatePrecision: 0.5,
        documentCount: 2,
        documentCoverage: 1,
        blockedItemCount: 0,
      },
    });
    if (result.status !== 'ready') throw new Error('Prévia FAPERJ deveria estar pronta.');
    expect(result.preview.candidates).toEqual([
      expect.objectContaining({
        title: 'Edital FAPERJ Nº 01/2026 — Programa de Apoio à Pesquisa',
        url: 'https://www.faperj.br/rp/downloads/Edital_FAPERJ_01_2026.pdf',
        documentUrls: ['https://www.faperj.br/rp/downloads/Edital_FAPERJ_01_2026.pdf'],
      }),
      expect.objectContaining({
        title: 'Chamada FAPERJ de Cooperação Internacional 2026',
        url: 'https://www.faperj.br/rp/downloads/Chamada_FAPERJ_Cooperacao_2026.pdf',
      }),
    ]);
  });

  it('reports FAPERJ as blocked when robots.txt changes, without fetching the annual page', async () => {
    const requested: string[] = [];
    const service = new PilotSourcesService(
      new SeedPreviewService({
        resolveHostname: async () => ['8.8.8.8'],
        requestFn: async (url) => {
          requested.push(url.href);
          return new Response('User-agent: *\nDisallow: /', {
            headers: { 'content-type': 'text/plain' },
          });
        },
      }),
    );

    await expect(service.preview('faperj')).resolves.toMatchObject({
      status: 'blocked_by_robots',
      metrics: { blockedItemCount: 1 },
    });
    expect(requested).toEqual(['https://www.faperj.br/robots.txt']);
  });

  it('keeps FINEP explicitly blocked without issuing any request', async () => {
    let requestCount = 0;
    const service = new PilotSourcesService(
      new SeedPreviewService({
        requestFn: async () => {
          requestCount += 1;
          throw new Error('FINEP não deve ser acessada.');
        },
      }),
    );

    expect(service.list()).toContainEqual(
      expect.objectContaining({ id: 'finep', mode: 'blocked' }),
    );
    await expect(service.preview('finep')).resolves.toMatchObject({
      status: 'blocked_by_robots',
      source: { id: 'finep', mode: 'blocked' },
      metrics: { blockedItemCount: 1, candidateCount: 0 },
    });
    expect(requestCount).toBe(0);
  });

  it('keeps a generic mestrado/doutorado fixture independent from any real university', async () => {
    const seed = parseSeedDefinition(JSON.parse(readFileSync(postgraduateSeedPath, 'utf8')));
    const preview = await new SeedPreviewService({
      resolveHostname: async () => ['8.8.8.8'],
      requestFn: async (url) =>
        url.pathname === '/robots.txt'
          ? new Response('User-agent: *\nAllow: /', {
              headers: { 'content-type': 'text/plain' },
            })
          : new Response(readFileSync(postgraduateHtmlPath, 'utf8'), {
              headers: { 'content-type': 'text/html' },
            }),
    }).preview(seed);

    expect(preview.candidates).toEqual([
      expect.objectContaining({
        title: 'Seleção de Mestrado em Computação 2027',
        url: 'https://posgraduacao.example.edu.br/mestrado-2027',
        documentUrls: ['https://posgraduacao.example.edu.br/documentos/edital-mestrado-2027.pdf'],
      }),
    ]);
    expect(preview.skippedCount).toBe(1);
  });

  it('does not call unreviewed discovery quality precision', () => {
    const metrics = calculatePilotPreviewMetrics({
      seedId: 'fixture',
      type: 'manual',
      dryRun: true,
      fetchedUrls: [],
      candidates: [
        {
          title: 'Edital',
          url: 'https://example.test/edital',
          date: null,
          documentUrls: [],
          matchedIncludePatterns: [],
        },
      ],
      skippedCount: 0,
      warnings: [],
    });

    expect(metrics).toMatchObject({
      candidatePrecision: null,
      falsePositiveCount: 0,
      pendingManualReviewCount: 1,
      documentCoverage: 0,
    });
  });
});
