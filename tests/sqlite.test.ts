import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { NoticeUpsertInput, SourceInput } from '../src/domain/catalog.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteCatalogRepository,
  SqliteSyncRunRepository,
} from '../src/infrastructure/sqlite/repositories.js';

const temporaryDirectories: string[] = [];
const source: SourceInput = {
  id: 'pci',
  name: 'PCI Concursos',
  baseUrl: 'https://www.pciconcursos.com.br/',
  createdAt: '2026-08-11T00:00:00.000Z',
};

function createTemporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-sqlite-'));
  temporaryDirectories.push(directory);
  const connection = openDatabase(join(directory, 'catalog.sqlite'));
  runMigrations(connection);
  return connection;
}

function notice(overrides: Partial<NoticeUpsertInput> = {}): NoticeUpsertInput {
  return {
    sourceId: 'pci',
    externalId: 'external-001',
    organization: 'Órgão de teste',
    title: 'Concurso de teste',
    summary: null,
    educationLevel: 'Superior',
    vacanciesSalaryRaw: '1 vaga',
    region: 'SUDESTE',
    uf: 'SP',
    registrationStart: '2026-08-01',
    registrationEnd: '2026-08-31',
    sourceOpenFlag: true,
    registrationStatus: 'open',
    sourceArticleUrl: 'https://example.invalid/noticia',
    officialUrl: null,
    sourceUpdatedAt: null,
    firstSeenAt: '2026-08-11T00:00:00.000Z',
    lastSeenAt: '2026-08-11T00:00:00.000Z',
    rawJson: '{"id":"external-001"}',
    positions: [{ name: 'Analista Administrativo' }],
    ...overrides,
  };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('SQLite migrations', () => {
  it('creates the complete initial schema and is idempotent', () => {
    const connection = createTemporaryDatabase();
    try {
      const tables = connection
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'notice_search_*' ORDER BY name",
        )
        .pluck()
        .all() as string[];

      expect(tables).toEqual([
        'access_policy_audits',
        'article_snapshots',
        'document_text_extractions',
        'documents',
        'interest_profiles',
        'notice_search',
        'notice_tags',
        'notices',
        'positions',
        'schema_migrations',
        'seed_profile_automation_approvals',
        'seed_registry',
        'seed_sync_candidate_document_sources',
        'seed_sync_candidate_sources',
        'seed_sync_candidate_url_aliases',
        'seed_sync_candidates',
        'seed_sync_run_candidates',
        'seed_sync_run_seeds',
        'seed_sync_runs',
        'seed_versions',
        'source_observations',
        'sources',
        'sync_runs',
        'tags',
      ]);
      expect(connection.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(connection.pragma('journal_mode', { simple: true })).toBe('wal');
      expect(runMigrations(connection)).toEqual([]);
    } finally {
      connection.close();
    }
  });
});

describe('SQLite repositories', () => {
  it('upserts notices and positions without duplicates', () => {
    const connection = createTemporaryDatabase();
    try {
      const repository = new SqliteCatalogRepository(connection);
      repository.upsertSource(source);

      const id = repository.upsertNotice(notice());
      const repeatedId = repository.upsertNotice(
        notice({
          title: 'Concurso de teste atualizado',
          positions: [{ name: ' analista administrativo ' }, { name: 'Técnico' }],
          lastSeenAt: '2026-08-12T00:00:00.000Z',
        }),
      );

      expect(repeatedId).toBe(id);
      expect(connection.prepare('SELECT COUNT(*) AS count FROM notices').get()).toEqual({
        count: 1,
      });
      expect(connection.prepare('SELECT title FROM notices WHERE id = ?').pluck().get(id)).toBe(
        'Concurso de teste atualizado',
      );
      expect(repository.listPositions(id).map((position) => position.normalizedName)).toEqual([
        'ANALISTA ADMINISTRATIVO',
        'TECNICO',
      ]);
    } finally {
      connection.close();
    }
  });

  it('removes positions missing from a later upsert while preserving received positions', () => {
    const connection = createTemporaryDatabase();
    try {
      const repository = new SqliteCatalogRepository(connection);
      repository.upsertSource(source);
      const id = repository.upsertNotice(
        notice({ positions: [{ name: 'Cargo removido' }, { name: 'Cargo mantido' }] }),
      );
      const retainedPositionId = repository
        .listPositions(id)
        .find((position) => position.normalizedName === 'CARGO MANTIDO')?.id;

      repository.upsertNotice(notice({ positions: [{ name: ' cargo mantido ' }] }));

      expect(repository.listPositions(id)).toEqual([
        {
          id: retainedPositionId,
          name: ' cargo mantido ',
          normalizedName: 'CARGO MANTIDO',
        },
      ]);
    } finally {
      connection.close();
    }
  });

  it('removes all positions when the received list is empty', () => {
    const connection = createTemporaryDatabase();
    try {
      const repository = new SqliteCatalogRepository(connection);
      repository.upsertSource(source);
      const id = repository.upsertNotice(
        notice({ positions: [{ name: 'Cargo A' }, { name: 'Cargo B' }] }),
      );

      repository.upsertNotice(notice({ positions: [] }));

      expect(repository.listPositions(id)).toEqual([]);
    } finally {
      connection.close();
    }
  });

  it('rolls back a notice when a position violates a constraint', () => {
    const connection = createTemporaryDatabase();
    try {
      const repository = new SqliteCatalogRepository(connection);
      repository.upsertSource(source);

      expect(() => repository.upsertNotice(notice({ positions: [{ name: '   ' }] }))).toThrow();
      expect(connection.prepare('SELECT COUNT(*) AS count FROM notices').get()).toEqual({
        count: 0,
      });
      expect(connection.prepare('SELECT COUNT(*) AS count FROM positions').get()).toEqual({
        count: 0,
      });
    } finally {
      connection.close();
    }
  });

  it('enforces foreign keys and updates a sync run', () => {
    const connection = createTemporaryDatabase();
    try {
      const catalog = new SqliteCatalogRepository(connection);
      const syncRuns = new SqliteSyncRunRepository(connection);

      expect(() =>
        syncRuns.start({
          sourceId: 'missing',
          startedAt: '2026-08-11T00:00:00.000Z',
          rawPayloadPath: null,
        }),
      ).toThrow();
      catalog.upsertSource(source);
      const id = syncRuns.start({
        id: 'run-001',
        sourceId: source.id,
        startedAt: '2026-08-11T00:00:00.000Z',
        rawPayloadPath: 'data/raw/pci.json',
      });
      syncRuns.finish({
        id,
        status: 'succeeded',
        finishedAt: '2026-08-11T00:01:00.000Z',
        discoveredCount: 3,
        savedCount: 3,
        downloadedCount: 0,
        failedCount: 0,
        errorSummary: null,
      });

      expect(
        connection.prepare('SELECT status, discovered_count FROM sync_runs WHERE id = ?').get(id),
      ).toEqual({ status: 'succeeded', discovered_count: 3 });
    } finally {
      connection.close();
    }
  });
});
