import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { ImportPciDiscoveryService } from '../src/application/import-pci-discovery.js';
import type { CatalogRepository } from '../src/domain/repositories.js';
import {
  mapPciNotice,
  parsePciListing,
  PCI_SOURCE_ID,
} from '../src/infrastructure/pci/discovery.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import { SqliteCatalogRepository } from '../src/infrastructure/sqlite/repositories.js';

const fixturePath = fileURLToPath(
  new URL('./fixtures/mcp/listar-concursos.sample.json', import.meta.url),
);

function loadFixture(): unknown {
  return JSON.parse(readFileSync(fixturePath, 'utf8')) as unknown;
}

describe('PCI discovery mapping', () => {
  it('maps external fields to the internal notice while preserving raw JSON', () => {
    const fixture = parsePciListing(loadFixture());
    const mapped = mapPciNotice(fixture.data[0], PCI_SOURCE_ID, '2026-08-11T12:00:00.000Z', {
      now: () => new Date('2026-08-11T12:00:00.000Z'),
    });

    expect(mapped.notice).toMatchObject({
      sourceId: 'pci',
      externalId: '900001',
      organization: 'Órgão de Exemplo - Inscrições Abertas',
      title: 'Órgão de Exemplo abre concurso para Analista',
      registrationStatus: 'open',
      sourceOpenFlag: true,
      positions: [{ name: 'ANALISTA ADMINISTRATIVO' }],
    });
    expect(JSON.parse(mapped.notice.rawJson)).toEqual(fixture.data[0]);
  });

  it('keeps the source flag but calculates a future registration as upcoming', () => {
    const fixture = parsePciListing(loadFixture());
    const mapped = mapPciNotice(fixture.data[1], PCI_SOURCE_ID, '2026-08-11T12:00:00.000Z', {
      now: () => new Date('2026-08-11T12:00:00.000Z'),
    });

    expect(mapped.notice.sourceOpenFlag).toBe(true);
    expect(mapped.notice.registrationStatus).toBe('upcoming');
  });

  it('imports every valid fixture record to SQLite', () => {
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const repository = new SqliteCatalogRepository(connection);
      const service = new ImportPciDiscoveryService(repository, {
        now: () => new Date('2026-08-11T12:00:00.000Z'),
      });

      const result = service.import(loadFixture());
      const repeatedResult = service.import(loadFixture());

      expect(result).toEqual({
        discoveredCount: 3,
        savedCount: 3,
        newCount: 3,
        updatedCount: 0,
        failedCount: 0,
        noticeIds: expect.arrayContaining([expect.any(String)]),
        failures: [],
      });
      expect(repeatedResult).toMatchObject({
        savedCount: 3,
        newCount: 0,
        updatedCount: 3,
        failedCount: 0,
      });
      expect(connection.prepare('SELECT COUNT(*) AS count FROM notices').get()).toEqual({
        count: 3,
      });
      expect(connection.prepare('SELECT COUNT(*) AS count FROM positions').get()).toEqual({
        count: 3,
      });
      expect(
        connection
          .prepare('SELECT registration_status FROM notices WHERE external_id = ?')
          .pluck()
          .get('900002'),
      ).toBe('upcoming');
    } finally {
      connection.close();
    }
  });

  it('isolates an invalid item and imports the remaining valid records', () => {
    const fixture = parsePciListing(loadFixture());
    const malformedPayload = {
      ...fixture,
      data: [...fixture.data, { id: 'not-a-number' }],
    };
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const service = new ImportPciDiscoveryService(new SqliteCatalogRepository(connection), {
        now: () => new Date('2026-08-11T12:00:00.000Z'),
      });

      const result = service.import(malformedPayload);

      expect(result.savedCount).toBe(3);
      expect(result.failedCount).toBe(1);
      expect(result.failures).toEqual([
        expect.objectContaining({ itemIndex: 3, externalId: null, code: 'invalid_record' }),
      ]);
      expect(connection.prepare('SELECT COUNT(*) AS count FROM notices').get()).toEqual({
        count: 3,
      });
    } finally {
      connection.close();
    }
  });

  it('treats unexpected external fields as an invalid record', () => {
    const fixture = parsePciListing(loadFixture());
    const payloadWithUnexpectedField = {
      ...fixture,
      data: [{ ...fixture.data[0], campo_nao_esperado: true }, ...fixture.data.slice(1)],
    };
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const service = new ImportPciDiscoveryService(new SqliteCatalogRepository(connection), {
        now: () => new Date('2026-08-11T12:00:00.000Z'),
      });

      const result = service.import(payloadWithUnexpectedField);

      expect(result.savedCount).toBe(2);
      expect(result.failures).toEqual([
        expect.objectContaining({ itemIndex: 0, code: 'invalid_record' }),
      ]);
    } finally {
      connection.close();
    }
  });

  it('continues after a persistence error for an individual item', () => {
    const persistedExternalIds: string[] = [];
    const repository: CatalogRepository = {
      upsertSource: () => undefined,
      upsertNotice: (input) => {
        if (input.externalId === '900002') {
          throw new Error('falha de banco simulada');
        }
        persistedExternalIds.push(input.externalId);
        return `local-${input.externalId}`;
      },
      findNoticeIdBySourceExternalId: () => undefined,
      listPositions: () => [],
    };
    const service = new ImportPciDiscoveryService(repository, {
      now: () => new Date('2026-08-11T12:00:00.000Z'),
    });

    const result = service.import(loadFixture());

    expect(result.savedCount).toBe(2);
    expect(result.failedCount).toBe(1);
    expect(result.failures).toEqual([
      expect.objectContaining({ itemIndex: 1, externalId: '900002', code: 'persistence_error' }),
    ]);
    expect(persistedExternalIds).toEqual(['900001', '900003']);
  });
});
