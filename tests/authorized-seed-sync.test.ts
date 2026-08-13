import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  AuthorizedSeedSyncService,
  type AuthorizedSeedDiscovery,
} from '../src/application/sync-authorized-seeds.js';
import { SafePdfDownloader } from '../src/infrastructure/documents/safe-pdf.js';
import { SeedPreviewService } from '../src/infrastructure/seeds/seed-preview.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteCatalogRepository,
  SqliteDocumentRepository,
  SqliteInterestProfileRepository,
  SqliteSeedRepository,
  SqliteSeedSyncRepository,
} from '../src/infrastructure/sqlite/repositories.js';
import { ManageSeedsService } from '../src/application/manage-seeds.js';

const directories: string[] = [];
const timestamp = '2026-08-13T12:00:00.000Z';

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

describe('authorized seed synchronization', () => {
  it('persists, deduplicates and preserves provenance before downloading exactly one authorized document', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      seeds.save(
        manualSeed('seed-a', 'https://example.test/chamada?utm_source=a'),
        'fixture-a',
        'active',
        timestamp,
        null,
      );
      seeds.save(
        manualSeed('seed-b', 'https://example.test/chamada'),
        'fixture-b',
        'active',
        timestamp,
        null,
      );
      seeds.approveAutomaticDownload('seed-a', profile.id, timestamp);
      seeds.approveAutomaticDownload('seed-b', profile.id, timestamp);

      let downloads = 0;
      const service = createService(connection, {
        download: async (noticeId, url) => {
          downloads += 1;
          expect(noticeId).toMatch(/^seed-[a-f0-9]{64}$/);
          expect(url).toBe('https://example.test/edital.pdf');
          return savedPdf('a');
        },
      });

      const first = await service.sync(profile.name);
      expect(first).toMatchObject({
        status: 'succeeded',
        counters: {
          discoveredCount: 2,
          candidateCount: 1,
          matchedCount: 1,
          authorizedCount: 1,
          downloadedCount: 1,
          failedCount: 0,
          blockedCount: 0,
        },
        candidates: [
          expect.objectContaining({
            classification: 'matched',
            lastExecutionOutcome: 'downloaded',
            sourceSeedIds: ['seed-a', 'seed-b'],
          }),
        ],
      });
      expect(downloads).toBe(1);
      expect(
        connection
          .prepare('SELECT candidate_id, seed_id FROM seed_sync_candidate_sources ORDER BY seed_id')
          .all(),
      ).toHaveLength(2);
      expect(
        connection.prepare('SELECT COUNT(*) FROM seed_sync_run_candidates').pluck().get(),
      ).toBe(1);
      expect(
        new SqliteDocumentRepository(connection).listByNoticeId(first.candidates[0]!.noticeId),
      ).toEqual([expect.objectContaining({ status: 'downloaded', contentSha256: 'a'.repeat(64) })]);

      const second = await service.sync(profile.name);
      expect(second).toMatchObject({
        status: 'succeeded',
        counters: { candidateCount: 1, alreadyDownloadedCount: 1, downloadedCount: 0 },
        candidates: [expect.objectContaining({ lastExecutionOutcome: 'already_downloaded' })],
      });
      expect(downloads).toBe(1);
      expect(connection.prepare('SELECT COUNT(*) FROM seed_sync_runs').pluck().get()).toBe(2);
      expect(
        connection.prepare('SELECT COUNT(*) FROM seed_sync_run_candidates').pluck().get(),
      ).toBe(2);
    } finally {
      connection.close();
    }
  });

  it('does not download a merged candidate until every contributing seed is explicitly approved', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      seeds.save(
        manualSeed('seed-approved', 'https://example.test/chamada'),
        'fixture',
        'active',
        timestamp,
        null,
      );
      seeds.save(
        manualSeed('seed-pending', 'https://example.test/chamada?utm_source=pending'),
        'fixture',
        'active',
        timestamp,
        null,
      );
      seeds.approveAutomaticDownload('seed-approved', profile.id, timestamp);
      let downloads = 0;
      const service = createService(connection, {
        download: async () => {
          downloads += 1;
          return savedPdf('b');
        },
      });

      await expect(service.sync(profile.name)).resolves.toMatchObject({
        status: 'succeeded',
        counters: { candidateCount: 1, pendingAuthorizationCount: 1, downloadedCount: 0 },
        candidates: [expect.objectContaining({ lastExecutionOutcome: 'pending_authorization' })],
      });
      expect(downloads).toBe(0);
    } finally {
      connection.close();
    }
  });

  it('keeps uncertain candidates in manual review even when their seed is approved', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      seeds.save(
        manualSeed('seed-ambiguous', 'https://example.test/chamada', [
          'https://example.test/edital-a.pdf',
          'https://example.test/edital-b.pdf',
        ]),
        'fixture',
        'active',
        timestamp,
        null,
      );
      seeds.approveAutomaticDownload('seed-ambiguous', profile.id, timestamp);
      let downloads = 0;
      const service = createService(connection, {
        download: async () => {
          downloads += 1;
          return savedPdf('c');
        },
      });

      await expect(service.sync(profile.name)).resolves.toMatchObject({
        status: 'succeeded',
        counters: { uncertainCount: 1, manualReviewCount: 1, downloadedCount: 0 },
        candidates: [expect.objectContaining({ lastExecutionOutcome: 'manual_review' })],
      });
      expect(downloads).toBe(0);
    } finally {
      connection.close();
    }
  });

  it('deduplicates different canonical URLs by a source-provided content hash without using the title', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      const sharedHash = 'e'.repeat(64);
      seeds.save(
        manualSeed('seed-hash-a', 'https://example.test/chamada-a', undefined, sharedHash),
        'fixture',
        'active',
        timestamp,
        null,
      );
      seeds.save(
        manualSeed('seed-hash-b', 'https://other.example.test/chamada-b', undefined, sharedHash),
        'fixture',
        'active',
        timestamp,
        null,
      );
      seeds.approveAutomaticDownload('seed-hash-a', profile.id, timestamp);
      seeds.approveAutomaticDownload('seed-hash-b', profile.id, timestamp);
      let downloads = 0;
      const service = createService(connection, {
        download: async () => {
          downloads += 1;
          return savedPdf('e');
        },
      });

      await expect(service.sync(profile.name)).resolves.toMatchObject({
        status: 'succeeded',
        counters: { discoveredCount: 2, candidateCount: 1, downloadedCount: 1 },
        candidates: [expect.objectContaining({ sourceSeedIds: ['seed-hash-a', 'seed-hash-b'] })],
      });
      expect(downloads).toBe(1);
      expect(
        connection.prepare('SELECT canonical_url, content_sha256 FROM seed_sync_candidates').all(),
      ).toEqual([expect.objectContaining({ content_sha256: sharedHash })]);
    } finally {
      connection.close();
    }
  });

  it('does not request a second URL when its known hash already has a downloaded document', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      const sharedHash = 'f'.repeat(64);
      seeds.save(
        manualSeed(
          'seed-known-hash-a',
          'https://example.test/chamada-a',
          ['https://example.test/edital-a.pdf'],
          sharedHash,
        ),
        'fixture',
        'active',
        timestamp,
        null,
      );
      seeds.approveAutomaticDownload('seed-known-hash-a', profile.id, timestamp);
      let downloads = 0;
      const service = createService(connection, {
        download: async () => {
          downloads += 1;
          return savedPdf('f');
        },
      });

      await expect(
        service.sync(profile.name, { seedIds: ['seed-known-hash-a'] }),
      ).resolves.toMatchObject({
        counters: { downloadedCount: 1 },
      });
      seeds.save(
        manualSeed(
          'seed-known-hash-b',
          'https://other.example.test/chamada-b',
          ['https://other.example.test/edital-b.pdf'],
          sharedHash,
        ),
        'fixture',
        'active',
        timestamp,
        null,
      );
      seeds.approveAutomaticDownload('seed-known-hash-b', profile.id, timestamp);

      await expect(
        service.sync(profile.name, { seedIds: ['seed-known-hash-b'] }),
      ).resolves.toMatchObject({
        status: 'succeeded',
        counters: { alreadyDownloadedCount: 1, downloadedCount: 0, failedCount: 0 },
      });
      expect(downloads).toBe(1);
      expect(connection.prepare('SELECT COUNT(*) FROM seed_sync_candidates').pluck().get()).toBe(1);
      expect(
        connection.prepare('SELECT COUNT(*) FROM seed_sync_candidate_sources').pluck().get(),
      ).toBe(2);
    } finally {
      connection.close();
    }
  });

  it('preserves a hash reported by a non-representative seed and avoids a redundant download', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      const sharedHash = 'e'.repeat(64);
      const prior = manualSeed(
        'seed-prior-content',
        'https://prior.example.test/chamada',
        ['https://prior.example.test/edital.pdf'],
        sharedHash,
      );
      const withoutHash = manualSeed('seed-common-a', 'https://common.example.test/chamada', [
        'https://common.example.test/edital.pdf',
      ]);
      const withHash = manualSeed(
        'seed-common-b',
        'https://common.example.test/chamada?utm_source=second',
        ['https://common.example.test/edital.pdf'],
        sharedHash,
      );
      for (const definition of [prior, withoutHash, withHash]) {
        seeds.save(definition, 'fixture', 'active', timestamp, null);
        seeds.approveAutomaticDownload(definition.id, profile.id, timestamp);
      }
      let downloads = 0;
      const service = createService(connection, {
        download: async () => {
          downloads += 1;
          return savedPdf('e');
        },
      });

      await expect(service.sync(profile.name, { seedIds: [prior.id] })).resolves.toMatchObject({
        counters: { downloadedCount: 1 },
      });
      await expect(
        service.sync(profile.name, { seedIds: [withoutHash.id, withHash.id] }),
      ).resolves.toMatchObject({
        status: 'succeeded',
        counters: { alreadyDownloadedCount: 1, downloadedCount: 0 },
        candidates: [expect.objectContaining({ lastExecutionOutcome: 'already_downloaded' })],
      });
      expect(downloads).toBe(1);
      expect(connection.prepare('SELECT COUNT(*) FROM seed_sync_candidates').pluck().get()).toBe(1);
    } finally {
      connection.close();
    }
  });

  it('merges a hash discovered after download without retaining a failed duplicate candidate', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      for (const [id, url, documentUrl] of [
        ['seed-post-hash-a', 'https://example.test/chamada-a', 'https://example.test/edital-a.pdf'],
        [
          'seed-post-hash-b',
          'https://other.example.test/chamada-b',
          'https://other.example.test/edital-b.pdf',
        ],
      ]) {
        seeds.save(manualSeed(id, url, [documentUrl]), 'fixture', 'active', timestamp, null);
        seeds.approveAutomaticDownload(id, profile.id, timestamp);
      }
      let downloads = 0;
      const service = createService(connection, {
        download: async () => {
          downloads += 1;
          return savedPdf('g');
        },
      });

      await expect(
        service.sync(profile.name, { seedIds: ['seed-post-hash-a'] }),
      ).resolves.toMatchObject({
        counters: { downloadedCount: 1 },
      });
      await expect(
        service.sync(profile.name, { seedIds: ['seed-post-hash-b'] }),
      ).resolves.toMatchObject({
        status: 'succeeded',
        counters: { alreadyDownloadedCount: 1, failedCount: 0, downloadedCount: 0 },
      });

      expect(downloads).toBe(2);
      expect(connection.prepare('SELECT COUNT(*) FROM seed_sync_candidates').pluck().get()).toBe(1);
      expect(
        connection.prepare("SELECT COUNT(*) FROM documents WHERE status = 'failed'").pluck().get(),
      ).toBe(0);
      expect(
        connection
          .prepare("SELECT COUNT(*) FROM documents WHERE status = 'downloaded'")
          .pluck()
          .get(),
      ).toBe(1);
      expect(
        connection.prepare('SELECT COUNT(*) FROM seed_sync_candidate_sources').pluck().get(),
      ).toBe(2);
    } finally {
      connection.close();
    }
  });

  it('preserves a downloaded PDF when it supersedes a failed record from the same URL', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      const sharedHash = 'b'.repeat(64);
      const documentUrl = 'https://example.test/edital.pdf';
      for (const [id, url, contentHash] of [
        ['seed-failed-known-hash', 'https://example.test/chamada-a', sharedHash],
        ['seed-successful-download', 'https://other.example.test/chamada-b', undefined],
      ]) {
        seeds.save(
          manualSeed(id, url, [documentUrl], contentHash),
          'fixture',
          'active',
          timestamp,
          null,
        );
        seeds.approveAutomaticDownload(id, profile.id, timestamp);
      }
      let attempts = 0;
      const service = createService(connection, {
        download: async () => {
          attempts += 1;
          if (attempts === 1) throw new Error('falha transitória');
          return savedPdf('b');
        },
      });

      await expect(
        service.sync(profile.name, { seedIds: ['seed-failed-known-hash'] }),
      ).resolves.toMatchObject({ status: 'partial', counters: { failedCount: 1 } });
      const second = await service.sync(profile.name, { seedIds: ['seed-successful-download'] });

      expect(second).toMatchObject({
        status: 'succeeded',
        counters: { downloadedCount: 1, alreadyDownloadedCount: 0, failedCount: 0 },
        candidates: [expect.objectContaining({ lastExecutionOutcome: 'downloaded' })],
      });
      expect(
        new SqliteDocumentRepository(connection).listByNoticeId(second.candidates[0]!.noticeId),
      ).toEqual([expect.objectContaining({ status: 'downloaded', contentSha256: sharedHash })]);
    } finally {
      connection.close();
    }
  });

  it('keeps every merged URL as an alias when later discovery omits its content hash', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      const sharedHash = 'c'.repeat(64);
      const first = manualSeed('seed-alias-a', 'https://example.test/chamada-a', [
        'https://example.test/edital-a.pdf',
      ]);
      const secondWithHash = manualSeed(
        'seed-alias-b',
        'https://other.example.test/chamada-b',
        ['https://other.example.test/edital-b.pdf'],
        sharedHash,
      );
      seeds.save(first, 'fixture', 'active', timestamp, null);
      seeds.save(secondWithHash, 'fixture', 'active', timestamp, null);
      seeds.approveAutomaticDownload(first.id, profile.id, timestamp);
      seeds.approveAutomaticDownload(secondWithHash.id, profile.id, timestamp);
      let downloads = 0;
      const service = createService(connection, {
        download: async () => {
          downloads += 1;
          return savedPdf('c');
        },
      });

      await service.sync(profile.name, { seedIds: [first.id] });
      // Simulates a persisted T24 database before migration 013. The existing
      // candidate URL must become an alias during the upgrade.
      connection.exec(`
        DROP TABLE seed_sync_candidate_document_sources;
        DROP TABLE seed_sync_candidate_url_aliases;
      `);
      connection
        .prepare('DELETE FROM schema_migrations WHERE id = ?')
        .run('013-seed-sync-candidate-aliases');
      expect(runMigrations(connection)).toEqual(['013-seed-sync-candidate-aliases']);
      expect(
        connection.prepare('SELECT canonical_url FROM seed_sync_candidate_url_aliases').all(),
      ).toEqual([{ canonical_url: 'https://example.test/chamada-a' }]);
      await expect(
        service.sync(profile.name, { seedIds: [secondWithHash.id] }),
      ).resolves.toMatchObject({ counters: { alreadyDownloadedCount: 1, downloadedCount: 0 } });

      const secondWithoutHash = manualSeed(
        secondWithHash.id,
        'https://other.example.test/chamada-b',
        ['https://other.example.test/edital-b.pdf'],
      );
      seeds.save(secondWithoutHash, 'fixture', 'active', timestamp, null);
      seeds.approveAutomaticDownload(secondWithoutHash.id, profile.id, timestamp);
      await expect(
        service.sync(profile.name, { seedIds: [secondWithoutHash.id] }),
      ).resolves.toMatchObject({ counters: { alreadyDownloadedCount: 1, downloadedCount: 0 } });

      expect(downloads).toBe(1);
      expect(
        connection
          .prepare(
            'SELECT canonical_url FROM seed_sync_candidate_url_aliases ORDER BY canonical_url',
          )
          .all(),
      ).toEqual([
        { canonical_url: 'https://example.test/chamada-a' },
        { canonical_url: 'https://other.example.test/chamada-b' },
      ]);
    } finally {
      connection.close();
    }
  });

  it('applies only the supplying seed allowlist to an authorized document', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      const documentSeed = apiSeed('seed-document-source', ['downloads.example.test']);
      const metadataSeed = apiSeed('seed-metadata-source', ['metadata.example.test']);
      for (const definition of [documentSeed, metadataSeed]) {
        seeds.save(definition, 'fixture', 'active', timestamp, null);
        seeds.approveAutomaticDownload(definition.id, profile.id, timestamp);
      }
      let receivedAllowedHosts: readonly string[] | undefined;
      const service = createService(
        connection,
        {
          download: async (_noticeId, _url, options) => {
            receivedAllowedHosts = options?.allowedHosts;
            return savedPdf('j');
          },
        },
        {
          testDryRun: async (seedId) => ({
            seedId,
            type: 'api',
            dryRun: true,
            fetchedUrls: ['https://catalog.example.test/editais'],
            candidates: [
              {
                title: 'Edital de Sistemas',
                url: 'https://catalog.example.test/chamada',
                date: '2026-12-01',
                documentUrls:
                  seedId === documentSeed.id ? ['https://downloads.example.test/edital.pdf'] : [],
                matchedIncludePatterns: [],
              },
            ],
            skippedCount: 0,
            warnings: [],
          }),
        },
      );

      await expect(service.sync(profile.name)).resolves.toMatchObject({
        status: 'succeeded',
        counters: { downloadedCount: 1, blockedCount: 0 },
      });
      expect(receivedAllowedHosts).toEqual(['downloads.example.test']);
    } finally {
      connection.close();
    }
  });

  it('keeps the seed allowlist on every document redirect', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      const definition = apiSeed('seed-redirect-allowlist');
      seeds.save(definition, 'fixture', 'active', timestamp, null);
      seeds.approveAutomaticDownload(definition.id, profile.id, timestamp);
      let outsideRequests = 0;
      const service = createService(
        connection,
        new SafePdfDownloader({
          dataDirectory: directory,
          resolveHostname: async () => ['8.8.8.8'],
          requestFn: async (url) => {
            if (url.hostname === 'outside.test') outsideRequests += 1;
            if (url.pathname === '/robots.txt') {
              return new Response('User-agent: *\nAllow: /', {
                headers: { 'content-type': 'text/plain' },
              });
            }
            if (url.hostname === 'seed.test') {
              return new Response(null, {
                status: 302,
                headers: { location: 'https://outside.test/edital.pdf' },
              });
            }
            throw new Error(`Unexpected request: ${url.href}`);
          },
        }),
        {
          testDryRun: async () => ({
            seedId: definition.id,
            type: 'api',
            dryRun: true,
            fetchedUrls: [definition.endpointUrl],
            candidates: [
              {
                title: 'Edital de Sistemas',
                url: 'https://seed.test/chamada',
                date: '2026-12-01',
                documentUrls: ['https://seed.test/edital.pdf'],
                matchedIncludePatterns: [],
              },
            ],
            skippedCount: 0,
            warnings: [],
          }),
        },
      );

      await expect(service.sync(profile.name)).resolves.toMatchObject({
        status: 'partial',
        counters: { blockedCount: 1, downloadedCount: 0 },
        candidates: [expect.objectContaining({ lastExecutionOutcome: 'blocked' })],
      });
      expect(outsideRequests).toBe(0);
    } finally {
      connection.close();
    }
  });

  it('rechecks the document destination and never requests a private literal URL', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      seeds.save(
        manualSeed('seed-private-document', 'https://example.test/chamada', [
          'http://127.0.0.1:3000/edital.pdf',
        ]),
        'fixture',
        'active',
        timestamp,
        null,
      );
      seeds.approveAutomaticDownload('seed-private-document', profile.id, timestamp);
      let requests = 0;
      const service = createService(
        connection,
        new SafePdfDownloader({
          dataDirectory: directory,
          resolveHostname: async () => ['8.8.8.8'],
          requestFn: async () => {
            requests += 1;
            return new Response('nÃ£o deveria requisitar');
          },
        }),
      );

      const result = await service.sync(profile.name);
      expect(result).toMatchObject({
        status: 'partial',
        counters: { blockedCount: 1, downloadedCount: 0 },
        candidates: [expect.objectContaining({ lastExecutionOutcome: 'blocked' })],
      });
      expect(requests).toBe(0);
      expect(
        new SqliteDocumentRepository(connection).listByNoticeId(result.candidates[0]!.noticeId),
      ).toEqual([expect.objectContaining({ status: 'rejected', failureCode: 'private_host' })]);
    } finally {
      connection.close();
    }
  });

  it('requires renewed approval after an edited seed configuration', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new SqliteInterestProfileRepository(connection);
      const seeds = new SqliteSeedRepository(connection);
      const profile = profiles.save(
        { name: 'Perfil edital', criteria: { ufs: [], education: null, terms: ['edital'] } },
        timestamp,
      );
      const initial = manualSeed('seed-edited', 'https://example.test/chamada');
      seeds.save(initial, 'fixture', 'active', timestamp, null);
      seeds.approveAutomaticDownload('seed-edited', profile.id, timestamp);
      seeds.save({ ...initial, name: 'Edital revisado' }, 'fixture', 'active', timestamp, null);
      let downloads = 0;
      const service = createService(connection, {
        download: async () => {
          downloads += 1;
          return savedPdf('d');
        },
      });

      await expect(service.sync(profile.name)).resolves.toMatchObject({
        counters: { pendingAuthorizationCount: 1, downloadedCount: 0 },
      });
      expect(downloads).toBe(0);
    } finally {
      connection.close();
    }
  });
});

function createService(
  connection: ReturnType<typeof openDatabase>,
  downloader: {
    download(
      noticeId: string,
      url: string,
      options?: { allowedHosts?: readonly string[] },
    ): ReturnType<SafePdfDownloader['download']>;
  },
  discovery: AuthorizedSeedDiscovery = new ManageSeedsService(
    new SqliteSeedRepository(connection),
    new SeedPreviewService(),
  ),
): AuthorizedSeedSyncService {
  const seeds = new SqliteSeedRepository(connection);
  return new AuthorizedSeedSyncService(
    new SqliteInterestProfileRepository(connection),
    seeds,
    seeds,
    new SqliteCatalogRepository(connection),
    new SqliteDocumentRepository(connection),
    new SqliteSeedSyncRepository(connection),
    discovery,
    downloader,
    () => new Date(timestamp),
  );
}

function apiSeed(id: string, allowedHosts = ['seed.test']) {
  return {
    version: 'seed/v1' as const,
    id,
    name: `Semente ${id}`,
    type: 'api' as const,
    endpointUrl: `https://${allowedHosts[0]!}/api/editais`,
    allowedHosts,
    minIntervalMs: 0,
    concurrency: 1,
    maxResponseBytes: 100_000,
  };
}

function manualSeed(
  id: string,
  url: string,
  documentUrls = ['https://example.test/edital.pdf'],
  contentHash?: string,
) {
  return {
    version: 'seed/v1' as const,
    id,
    name: `Semente ${id}`,
    type: 'manual' as const,
    items: [
      {
        title: 'Edital de Sistemas',
        url,
        date: '2026-12-01',
        documentUrls,
        ...(contentHash === undefined ? {} : { contentHash }),
      },
    ],
  };
}

function savedPdf(seed: string) {
  return {
    finalUrl: 'https://example.test/edital.pdf',
    originHost: 'example.test',
    contentSha256: seed.repeat(64),
    relativePath: `documents/seed/${seed.repeat(64)}.pdf`,
    mimeType: 'application/pdf',
    byteSize: 42,
  };
}

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'authorized-seed-sync-'));
  directories.push(directory);
  return directory;
}
