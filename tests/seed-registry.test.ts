import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { ManageSeedsService } from '../src/application/manage-seeds.js';
import { SeedPreviewService } from '../src/infrastructure/seeds/seed-preview.js';
import { parseSeedDefinition } from '../src/infrastructure/seeds/seed-schema.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import { SqliteSeedRepository } from '../src/infrastructure/sqlite/repositories.js';
import { SqliteInterestProfileRepository } from '../src/infrastructure/sqlite/repositories.js';

const validPath = fileURLToPath(new URL('./fixtures/seeds/v1/valid-listing.json', import.meta.url));
const invalidPath = fileURLToPath(
  new URL('./fixtures/seeds/v1/invalid-script.json', import.meta.url),
);
const validSeed = JSON.parse(readFileSync(validPath, 'utf8')) as unknown;

describe('seed registry', () => {
  it('rejects an invalid versioned fixture before it can be registered', () => {
    expect(() =>
      parseSeedDefinition(JSON.parse(readFileSync(invalidPath, 'utf8')) as unknown),
    ).toThrow('Semente inválida');
    expect(() =>
      parseSeedDefinition({
        ...(validSeed as Record<string, unknown>),
        selectors: {
          ...(validSeed as { selectors: Record<string, unknown> }).selectors,
          title: '[',
        },
      }),
    ).toThrow('Seletor CSS malformado');
  });

  it('supports every declared adapter type with a strict versioned schema', () => {
    const common = {
      version: 'seed/v1',
      id: 'source-api',
      name: 'Fonte',
      allowedHosts: ['api.example.test'],
      minIntervalMs: 0,
      concurrency: 1,
      maxResponseBytes: 1024,
    };
    const definitions: unknown[] = [
      { ...common, type: 'api', endpointUrl: 'https://api.example.test/items' },
      { ...common, id: 'source-rss', type: 'rss', feedUrl: 'https://api.example.test/feed.xml' },
      {
        ...common,
        id: 'source-sitemap',
        type: 'sitemap',
        sitemapUrl: 'https://api.example.test/sitemap.xml',
      },
      {
        version: 'seed/v1',
        id: 'source-manual',
        name: 'Fonte',
        type: 'manual',
        items: [{ title: 'Edital', url: 'https://manual.example.test/1' }],
      },
    ];
    expect(definitions.map(parseSeedDefinition).map((seed) => seed.type)).toEqual([
      'api',
      'rss',
      'sitemap',
      'manual',
    ]);
  });

  it('stores origin, validation timestamp and pause state', () => {
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const now = new Date('2026-08-13T12:00:00.000Z');
      const service = new ManageSeedsService(
        new SqliteSeedRepository(connection),
        new SeedPreviewService(),
        () => now,
      );
      const added = service.add(validSeed, 'tests/fixtures/seeds/v1/valid-listing.json');
      const paused = service.pause(added.definition.id);

      expect(added).toMatchObject({
        origin: 'tests/fixtures/seeds/v1/valid-listing.json',
        state: 'active',
        lastValidatedAt: now.toISOString(),
        validationError: null,
      });
      expect(paused).toMatchObject({
        state: 'paused',
        definition: expect.objectContaining({ version: 'seed/v1' }),
      });
    } finally {
      connection.close();
    }
  });

  it('keeps immutable configuration history and appends a new version on rollback', () => {
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const now = new Date('2026-08-13T12:00:00.000Z');
      const service = new ManageSeedsService(
        new SqliteSeedRepository(connection),
        new SeedPreviewService(),
        () => now,
      );
      service.add(validSeed, 'initial-fixture');
      service.add(
        { ...(validSeed as Record<string, unknown>), name: 'Editais atualizados' },
        'edited-fixture',
      );

      expect(service.history('universidade-exemplo-editais')).toEqual([
        expect.objectContaining({ versionNumber: 2, origin: 'edited-fixture' }),
        expect.objectContaining({ versionNumber: 1, origin: 'initial-fixture' }),
      ]);

      const restored = service.restore('universidade-exemplo-editais', 1);
      expect(restored.definition.name).toBe('Editais da Universidade de Exemplo');
      expect(service.history('universidade-exemplo-editais')).toEqual([
        expect.objectContaining({ versionNumber: 3, origin: 'initial-fixture' }),
        expect.objectContaining({ versionNumber: 2, origin: 'edited-fixture' }),
        expect.objectContaining({ versionNumber: 1, origin: 'initial-fixture' }),
      ]);
    } finally {
      connection.close();
    }
  });

  it('revokes profile automation approval after an edit and after a rollback', () => {
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const repository = new SqliteSeedRepository(connection);
      const timestamp = '2026-08-13T12:00:00.000Z';
      const profile = new SqliteInterestProfileRepository(connection).save(
        { name: 'Perfil aprovado', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      repository.save(parseSeedDefinition(validSeed), 'initial-fixture', 'active', timestamp, null);
      repository.approveAutomaticDownload('universidade-exemplo-editais', profile.id, timestamp);
      expect(approvalCount(connection)).toBe(1);

      repository.save(
        parseSeedDefinition({ ...(validSeed as Record<string, unknown>), name: 'Fonte editada' }),
        'edited-fixture',
        'active',
        '2026-08-13T12:01:00.000Z',
        null,
      );
      expect(approvalCount(connection)).toBe(0);

      repository.approveAutomaticDownload(
        'universidade-exemplo-editais',
        profile.id,
        '2026-08-13T12:02:00.000Z',
      );
      expect(approvalCount(connection)).toBe(1);
      repository.restoreVersion('universidade-exemplo-editais', 1, '2026-08-13T12:03:00.000Z');
      expect(approvalCount(connection)).toBe(0);
    } finally {
      connection.close();
    }
  });

  it('backfills version one when migrating a registry that already has migration 009', () => {
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const repository = new SqliteSeedRepository(connection);
      repository.save(
        parseSeedDefinition(validSeed),
        'legacy-fixture',
        'active',
        '2026-08-13T12:00:00.000Z',
        null,
      );
      connection.exec(`
        DROP TABLE seed_profile_automation_approvals;
        DROP TABLE seed_versions;
        DELETE FROM schema_migrations WHERE id = '011-seed-history-and-automation';
      `);

      expect(runMigrations(connection)).toEqual(['011-seed-history-and-automation']);
      expect(repository.listVersions('universidade-exemplo-editais')).toEqual([
        expect.objectContaining({ versionNumber: 1, origin: 'legacy-fixture' }),
      ]);
    } finally {
      connection.close();
    }
  });

  it('previews an unsaved definition without creating a registry row', async () => {
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const repository = new SqliteSeedRepository(connection);
      const service = new ManageSeedsService(repository, new SeedPreviewService());
      const preview = await service.previewDefinition({
        version: 'seed/v1',
        id: 'manual-preview-only',
        name: 'Prévia manual',
        type: 'manual',
        items: [{ title: 'Edital de teste', url: 'https://example.test/edital.pdf' }],
      });

      expect(preview.candidates).toHaveLength(1);
      expect(repository.findById('manual-preview-only')).toBeUndefined();
      expect(repository.list()).toEqual([]);
    } finally {
      connection.close();
    }
  });

  it('produces a deterministic listing preview without downloading documents or leaving allowed hosts', async () => {
    const requested: Array<{ url: string; address: string }> = [];
    let now = 0;
    const requestFn = async (url: URL, address: string) => {
      requested.push({ url: url.href, address });
      if (url.pathname === '/robots.txt') {
        return new Response('User-agent: *\nAllow: /', {
          headers: { 'content-type': 'text/plain' },
        });
      }
      return new Response(
        `
        <article class="opportunity"><a class="detail" href="/mestrado-2027">Detalhe</a><h2 class="title">Mestrado em Computação</h2><time class="deadline">2026-12-01</time><a class="document" href="https://evil.example/edital.pdf">PDF</a></article>
        <article class="opportunity"><a class="detail" href="/encerrado">Detalhe</a><h2 class="title">Mestrado encerrado</h2></article>
      `,
        { headers: { 'content-type': 'text/html' } },
      );
    };
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const service = new ManageSeedsService(
        new SqliteSeedRepository(connection),
        new SeedPreviewService({
          requestFn,
          resolveHostname: async () => ['8.8.8.8'],
          now: () => now,
          sleep: async (milliseconds) => {
            now += milliseconds;
          },
        }),
        () => new Date('2026-08-13T12:00:00.000Z'),
      );
      service.add(validSeed, 'fixture');
      const preview = await service.testDryRun('universidade-exemplo-editais');

      expect(requested).toEqual([
        { url: 'https://editais.example.edu.br/robots.txt', address: '8.8.8.8' },
        { url: 'https://editais.example.edu.br/abertos', address: '8.8.8.8' },
      ]);
      expect(preview).toMatchObject({
        dryRun: true,
        fetchedUrls: ['https://editais.example.edu.br/abertos'],
        skippedCount: 1,
      });
      expect(preview.candidates).toEqual([
        expect.objectContaining({
          title: 'Mestrado em Computação',
          url: 'https://editais.example.edu.br/mestrado-2027',
          date: '2026-12-01',
          documentUrls: [],
          matchedIncludePatterns: ['mestrado'],
        }),
      ]);
    } finally {
      connection.close();
    }
  });

  it('honors the configured minimum interval by origin without delaying the test suite', async () => {
    let now = 10_000;
    const startedAt: number[] = [];
    const waits: number[] = [];
    let activeRequests = 0;
    let maximumActiveRequests = 0;
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const service = new ManageSeedsService(
        new SqliteSeedRepository(connection),
        new SeedPreviewService({
          resolveHostname: async () => ['8.8.8.8'],
          now: () => now,
          sleep: async (milliseconds) => {
            waits.push(milliseconds);
            now += milliseconds;
          },
          requestFn: async (url) => {
            startedAt.push(now);
            activeRequests += 1;
            maximumActiveRequests = Math.max(maximumActiveRequests, activeRequests);
            activeRequests -= 1;
            return url.pathname === '/robots.txt'
              ? new Response('User-agent: *\nAllow: /', {
                  headers: { 'content-type': 'text/plain' },
                })
              : new Response('<main></main>', { headers: { 'content-type': 'text/html' } });
          },
        }),
      );
      service.add(
        { ...(validSeed as Record<string, unknown>), minIntervalMs: 1_000, concurrency: 1 },
        'interval-fixture',
      );

      await service.testDryRun('universidade-exemplo-editais');

      expect(waits).toEqual([1_000]);
      expect(startedAt).toEqual([10_000, 11_000]);
      expect(maximumActiveRequests).toBeLessThanOrEqual(1);
    } finally {
      connection.close();
    }
  });

  it('starts the timeout after a politeness wait that exceeds the transport budget', async () => {
    let listingReceivedAbortedSignal = false;
    const service = new SeedPreviewService({
      timeoutMs: 10,
      resolveHostname: async () => ['8.8.8.8'],
      sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
      requestFn: async (url, _address, init) => {
        if (url.pathname === '/robots.txt') {
          return new Response('User-agent: *\nAllow: /', {
            headers: { 'content-type': 'text/plain' },
          });
        }
        listingReceivedAbortedSignal = init.signal?.aborted === true;
        if (listingReceivedAbortedSignal) throw new Error('sinal já deveria estar ativo');
        return new Response('<main></main>', { headers: { 'content-type': 'text/html' } });
      },
    });
    const seed = parseSeedDefinition({
      ...(validSeed as Record<string, unknown>),
      minIntervalMs: 40,
      concurrency: 1,
    });

    await expect(service.preview(seed)).resolves.toMatchObject({ dryRun: true });
    expect(listingReceivedAbortedSignal).toBe(false);
  });

  it('keeps the transport timeout active while consuming a slow response body', async () => {
    let abortedWhileReading = false;
    const service = new SeedPreviewService({
      timeoutMs: 10,
      resolveHostname: async () => ['8.8.8.8'],
      requestFn: async (url, _address, init) => {
        if (url.pathname === '/robots.txt') {
          return new Response('User-agent: *\nAllow: /', {
            headers: { 'content-type': 'text/plain' },
          });
        }
        return new Response(
          new ReadableStream({
            start(controller) {
              init.signal?.addEventListener(
                'abort',
                () => {
                  abortedWhileReading = true;
                  controller.error(init.signal?.reason);
                },
                { once: true },
              );
            },
          }),
          { headers: { 'content-type': 'text/html' } },
        );
      },
    });
    const seed = parseSeedDefinition({
      ...(validSeed as Record<string, unknown>),
      minIntervalMs: 0,
      concurrency: 1,
    });

    await expect(service.preview(seed)).rejects.toBeDefined();
    expect(abortedWhileReading).toBe(true);
  });

  it('serializes concurrent previews until a slow body is consumed and spaces their starts', async () => {
    let now = 0;
    let robotsRequests = 0;
    const listingStartedAt: number[] = [];
    let releaseFirstBody: () => void = () => undefined;
    let signalFirstBodyRead: () => void = () => undefined;
    const firstBodyPermit = new Promise<void>((resolve) => {
      releaseFirstBody = resolve;
    });
    const firstBodyRead = new Promise<void>((resolve) => {
      signalFirstBodyRead = resolve;
    });
    const service = new SeedPreviewService({
      resolveHostname: async () => ['8.8.8.8'],
      now: () => now,
      sleep: async (milliseconds) => {
        now += milliseconds;
      },
      requestFn: async (url) => {
        if (url.pathname === '/robots.txt') {
          robotsRequests += 1;
          return new Response('User-agent: *\nAllow: /', {
            headers: { 'content-type': 'text/plain' },
          });
        }
        listingStartedAt.push(now);
        if (listingStartedAt.length === 1) {
          return new Response(
            new ReadableStream({
              async pull(controller) {
                signalFirstBodyRead();
                await firstBodyPermit;
                controller.enqueue(new TextEncoder().encode('<main></main>'));
                controller.close();
              },
            }),
            { headers: { 'content-type': 'text/html' } },
          );
        }
        return new Response('<main></main>', { headers: { 'content-type': 'text/html' } });
      },
    });
    const seed = parseSeedDefinition({
      ...(validSeed as Record<string, unknown>),
      minIntervalMs: 30,
      concurrency: 1,
    });

    const previews = Promise.all([
      service.preview(seed),
      service.preview(seed),
      service.preview(seed),
    ]);
    await firstBodyRead;

    expect(robotsRequests).toBe(1);
    expect(listingStartedAt).toEqual([30]);

    releaseFirstBody();
    await previews;

    expect(listingStartedAt).toEqual([30, 60, 90]);
  });

  it('blocks loopback and private destinations before a preview can issue a request', async () => {
    for (const hostname of ['127.0.0.1', '10.0.0.1']) {
      let dnsCalls = 0;
      let requestCalls = 0;
      const connection = openDatabase(':memory:');
      try {
        runMigrations(connection);
        const service = new ManageSeedsService(
          new SqliteSeedRepository(connection),
          new SeedPreviewService({
            resolveHostname: async () => {
              dnsCalls += 1;
              return ['8.8.8.8'];
            },
            requestFn: async () => {
              requestCalls += 1;
              return new Response('não deveria acessar');
            },
          }),
        );
        service.add(
          {
            ...(validSeed as Record<string, unknown>),
            startUrl: `http://${hostname}:3000/admin`,
            allowedHosts: [hostname],
          },
          'private-fixture',
        );

        await expect(service.testDryRun('universidade-exemplo-editais')).rejects.toThrow(
          'política de acesso',
        );
        expect(dnsCalls).toBe(0);
        expect(requestCalls).toBe(0);
      } finally {
        connection.close();
      }
    }
  });

  it('blocks a hostname that resolves to a private address before fetching robots or the page', async () => {
    let requestCalls = 0;
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const service = new ManageSeedsService(
        new SqliteSeedRepository(connection),
        new SeedPreviewService({
          resolveHostname: async () => ['10.0.0.8'],
          requestFn: async () => {
            requestCalls += 1;
            return new Response('não deveria acessar');
          },
        }),
      );
      service.add(validSeed, 'private-dns-fixture');

      await expect(service.testDryRun('universidade-exemplo-editais')).rejects.toThrow(
        'política de acesso',
      );
      expect(requestCalls).toBe(0);
    } finally {
      connection.close();
    }
  });

  it('evaluates robots before requesting the listing page', async () => {
    const requested: string[] = [];
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const service = new ManageSeedsService(
        new SqliteSeedRepository(connection),
        new SeedPreviewService({
          resolveHostname: async () => ['8.8.8.8'],
          requestFn: async (url) => {
            requested.push(url.href);
            return new Response('User-agent: *\nDisallow: /abertos', {
              headers: { 'content-type': 'text/plain' },
            });
          },
        }),
      );
      service.add(validSeed, 'robots-fixture');

      await expect(service.testDryRun('universidade-exemplo-editais')).rejects.toThrow(
        'robots.txt não permite',
      );
      expect(requested).toEqual(['https://editais.example.edu.br/robots.txt']);
    } finally {
      connection.close();
    }
  });

  it('marks the seed as blocked_by_robots without offering a forced preview', async () => {
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const repository = new SqliteSeedRepository(connection);
      const service = new ManageSeedsService(
        repository,
        new SeedPreviewService({
          resolveHostname: async () => ['8.8.8.8'],
          requestFn: async (url) =>
            url.pathname === '/robots.txt'
              ? new Response('User-agent: *\nDisallow: /abertos', {
                  headers: { 'content-type': 'text/plain' },
                })
              : new Response('<main></main>', { headers: { 'content-type': 'text/html' } }),
        }),
        () => new Date('2026-08-13T12:00:00.000Z'),
      );
      service.add(validSeed, 'blocked-fixture');

      await expect(service.testDryRun('universidade-exemplo-editais')).rejects.toThrow(
        'robots.txt não permite',
      );
      expect(repository.findById('universidade-exemplo-editais')?.state).toBe('blocked_by_robots');
      await expect(service.testDryRun('universidade-exemplo-editais')).rejects.toThrow(
        'blocked_by_robots',
      );
    } finally {
      connection.close();
    }
  });

  it('requires an active seed before any dry-run request', async () => {
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const service = new ManageSeedsService(
        new SqliteSeedRepository(connection),
        new SeedPreviewService({
          requestFn: async () => {
            throw new Error('rede não deveria ser usada');
          },
        }),
        () => new Date('2026-08-13T12:00:00.000Z'),
      );
      service.add(validSeed, 'fixture');
      service.pause('universidade-exemplo-editais');
      await expect(service.testDryRun('universidade-exemplo-editais')).rejects.toThrow('paused');
    } finally {
      connection.close();
    }
  });
});

function approvalCount(connection: ReturnType<typeof openDatabase>): number {
  return Number(
    connection.prepare('SELECT COUNT(*) FROM seed_profile_automation_approvals').pluck().get(),
  );
}
