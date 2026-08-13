import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { ImportDouDiscoveryService } from '../src/application/import-dou-discovery.js';
import type {
  CatalogRepository,
  SourceObservabilityRepository,
} from '../src/domain/repositories.js';
import type { SourceObservationInput } from '../src/domain/source-observability.js';
import { mapDouArticle, parseDouEdition } from '../src/infrastructure/dou/discovery.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteCatalogRepository,
  SqliteSourceObservabilityRepository,
} from '../src/infrastructure/sqlite/repositories.js';

const fixturePath = fileURLToPath(new URL('./fixtures/dou/v1/edition.xml', import.meta.url));
const contractPath = fileURLToPath(new URL('./fixtures/dou/v1/contract.json', import.meta.url));
const fixture = readFileSync(fixturePath, 'utf8');
const secondArticlePdfPage =
  'pdfPage="https://pesquisa.in.gov.br/imprensa/jsp/visualiza/index.jsp?data=19/06/2020&amp;jornal=530&amp;pagina=237"';

describe('DOU INLABS discovery contract', () => {
  it('maps the anonymized, versioned INLABS XML fixture to stable catalog fields', () => {
    const contract = JSON.parse(readFileSync(contractPath, 'utf8')) as {
      fixtureVersion: string;
      records: number;
    };
    const edition = parseDouEdition(fixture);
    const mapped = mapDouArticle(edition.articles[0], '2026-08-13T12:00:00.000Z');

    expect(contract).toMatchObject({ fixtureVersion: 'dou-inlabs-v1', records: 2 });
    expect(edition.articles).toHaveLength(contract.records);
    expect(mapped.notice).toMatchObject({
      sourceId: 'dou',
      externalId: '14955328',
      organization: 'Ministério de Exemplo/Universidade Federal de Exemplo',
      title: 'EDITAL Nº 12, DE 19 DE JUNHO DE 2020',
      summary: 'Abre inscrições para concurso público.',
      sourceUpdatedAt: '2020-06-19',
      sourceArticleUrl:
        'https://pesquisa.in.gov.br/imprensa/jsp/visualiza/index.jsp?data=19/06/2020&jornal=530&pagina=236',
      registrationStatus: 'unknown',
    });
  });

  it('isolates malformed articles while recording parser coverage and data age', () => {
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const now = new Date('2026-08-13T12:00:00.000Z');
      const service = new ImportDouDiscoveryService(
        new SqliteCatalogRepository(connection),
        new SqliteSourceObservabilityRepository(connection),
        () => now,
      );
      const result = service.import(fixture.replace(secondArticlePdfPage, ''));

      expect(result).toMatchObject({ discoveredCount: 2, savedCount: 1, failedCount: 1 });
      expect(result.failures).toEqual([
        expect.objectContaining({ itemIndex: 1, code: 'invalid_record' }),
      ]);
      const observability = new SqliteSourceObservabilityRepository(connection);
      observability.record({
        sourceId: 'dou',
        observedAt: '2026-08-13T11:00:00.000Z',
        discoveredCount: 1,
        parsedCount: 1,
        parserFailureCount: 0,
        savedCount: 1,
      });
      expect(observability.listMetrics(now)).toEqual([
        expect.objectContaining({
          sourceId: 'dou',
          runsCount: 2,
          discoveredCount: 3,
          parsedCount: 2,
          parserFailureCount: 1,
          savedCount: 2,
          parserCoverage: 2 / 3,
          parserFailureRate: 1 / 3,
          catalogCoverage: 2 / 3,
          dataAgeSeconds: 0,
        }),
      ]);
    } finally {
      connection.close();
    }
  });

  it('does not treat a repository failure as a parser break', () => {
    const observations: SourceObservationInput[] = [];
    const catalog: CatalogRepository = {
      upsertSource: () => undefined,
      findNoticeIdBySourceExternalId: () => undefined,
      upsertNotice: (notice) => {
        if (notice.externalId === '14955329') throw new Error('falha de SQLite simulada');
        return `local-${notice.externalId}`;
      },
      listPositions: () => [],
    };
    const observability: SourceObservabilityRepository = {
      record: (observation) => observations.push(observation),
      listMetrics: () => [],
    };

    const result = new ImportDouDiscoveryService(
      catalog,
      observability,
      () => new Date('2026-08-13T12:00:00.000Z'),
    ).import(fixture);

    expect(result).toMatchObject({ discoveredCount: 2, savedCount: 1, failedCount: 1 });
    expect(result.failures).toEqual([
      expect.objectContaining({ itemIndex: 1, externalId: '14955329', code: 'persistence_error' }),
    ]);
    expect(observations).toEqual([
      expect.objectContaining({
        discoveredCount: 2,
        parsedCount: 2,
        parserFailureCount: 0,
        savedCount: 1,
      }),
    ]);
  });

  it('keeps word boundaries between adjacent HTML blocks in Texto', () => {
    const edition = parseDouEdition(
      fixture
        .replace(
          '<Ementa><![CDATA[ Abre inscrições para concurso público. ]]></Ementa>',
          '<Ementa />',
        )
        .replace(
          '<p class="identifica">EDITAL Nº 12</p><p>Órgão anonimizado torna pública a abertura do concurso.</p>',
          '<p>Primeiro.</p><p>Segundo.</p><br>Linha',
        ),
    );
    const mapped = mapDouArticle(edition.articles[0], '2026-08-13T12:00:00.000Z');

    expect(mapped.notice.summary).toBe('Primeiro. Segundo. Linha');
    expect(JSON.parse(mapped.notice.rawJson)).toMatchObject({
      texto: '<p>Primeiro.</p><p>Segundo.</p><br>Linha',
    });
  });

  it('keeps column boundaries between table headers and cells in Texto', () => {
    const edition = parseDouEdition(
      fixture
        .replace(
          '<Ementa><![CDATA[ Abre inscrições para concurso público. ]]></Ementa>',
          '<Ementa />',
        )
        .replace(
          '<p class="identifica">EDITAL Nº 12</p><p>Órgão anonimizado torna pública a abertura do concurso.</p>',
          '<table><tr><th>Cargo</th><th>Vagas</th></tr><tr><td>Analista</td><td>10</td></tr></table>',
        ),
    );
    const mapped = mapDouArticle(edition.articles[0], '2026-08-13T12:00:00.000Z');

    expect(mapped.notice.summary).toBe('Cargo Vagas Analista 10');
  });

  it('rejects an edition with no article rather than silently reporting coverage', () => {
    expect(() => parseDouEdition('<edition />')).toThrow('não contém artigos');
  });
});
