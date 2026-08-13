import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { QueryCatalogService } from '../src/application/query-catalog.js';
import type { NoticeUpsertInput } from '../src/domain/catalog.js';
import type { DocumentInput } from '../src/domain/document.js';
import {
  formatCatalogDetails,
  formatCatalogList,
  serializeCatalogDetails,
  serializeCatalogList,
} from '../src/presentation/catalog-output.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import { initialMigration } from '../src/infrastructure/sqlite/migrations/001-initial.js';
import { documentOriginTypeMigration } from '../src/infrastructure/sqlite/migrations/002-document-origin-type.js';
import { documentUrlRevisionsMigration } from '../src/infrastructure/sqlite/migrations/003-document-url-revisions.js';
import { documentTextExtractionsMigration } from '../src/infrastructure/sqlite/migrations/004-document-text-extractions.js';
import { noticeSearchFtsMigration } from '../src/infrastructure/sqlite/migrations/005-notice-search-fts.js';
import {
  SqliteArticleSnapshotRepository,
  SqliteCatalogQueryRepository,
  SqliteCatalogRepository,
  SqliteDocumentRepository,
  SqliteDocumentTextExtractionRepository,
  SqliteNoticeTagRepository,
} from '../src/infrastructure/sqlite/repositories.js';

const temporaryDirectories: string[] = [];

function createDatabase() {
  const directory = temporaryDirectory();
  const connection = openDatabase(join(directory, 'catalog.sqlite'));
  runMigrations(connection);
  return connection;
}

function temporaryDirectory() {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-query-'));
  temporaryDirectories.push(directory);
  return directory;
}

function notice(
  id: string,
  registrationStatus: NoticeUpsertInput['registrationStatus'],
  registrationEnd: string | null,
  uf: string | null,
): NoticeUpsertInput {
  return {
    id,
    sourceId: 'pci',
    externalId: id,
    organization: `Órgão ${id}`,
    title: `Concurso ${id}`,
    summary: `Resumo ${id}`,
    educationLevel: 'Superior',
    vacanciesSalaryRaw: '1 vaga',
    region: 'SUDESTE',
    uf,
    registrationStart: '2026-08-01',
    registrationEnd,
    sourceOpenFlag: registrationStatus === 'open',
    registrationStatus,
    sourceArticleUrl: `https://www.pciconcursos.com.br/noticias/${id}`,
    officialUrl: `https://orgao.example.org/${id}`,
    sourceUpdatedAt: null,
    firstSeenAt: '2026-08-12T10:00:00.000Z',
    lastSeenAt: '2026-08-12T11:00:00.000Z',
    rawJson: JSON.stringify({ id }),
    positions: [{ name: `Cargo ${id}` }],
  };
}

function document(noticeId: string, overrides: Partial<DocumentInput> = {}): DocumentInput {
  return {
    id: 'document-downloaded',
    noticeId,
    kind: 'edital',
    label: 'Edital de abertura',
    originType: 'remote',
    originUrl: 'https://banca.example.org/edital.pdf',
    finalUrl: 'https://cdn.example.org/edital.pdf',
    originHost: 'banca.example.org',
    status: 'downloaded',
    failureCode: null,
    failureDetail: null,
    contentSha256: 'a'.repeat(64),
    filePath: 'documents/notice-open/a.pdf',
    mimeType: 'application/pdf',
    byteSize: 100,
    discoveredAt: '2026-08-12T10:00:00.000Z',
    downloadedAt: '2026-08-12T10:00:01.000Z',
    lastAttemptAt: '2026-08-12T10:00:01.000Z',
    ...overrides,
  };
}

function seed(connection: ReturnType<typeof openDatabase>) {
  const catalog = new SqliteCatalogRepository(connection);
  catalog.upsertSource({
    id: 'pci',
    name: 'PCI Concursos',
    baseUrl: 'https://www.pciconcursos.com.br/',
    createdAt: '2026-08-12T10:00:00.000Z',
  });
  catalog.upsertNotice(notice('notice-open', 'open', '2026-08-20', 'SP'));
  catalog.upsertNotice({
    ...notice('notice-upcoming', 'upcoming', '2026-09-01', 'SC'),
    registrationStart: '2026-08-17',
  });
  catalog.upsertNotice(notice('notice-closed', 'closed', '2026-08-10', 'SP'));
  catalog.upsertNotice(notice('notice-unknown', 'unknown', null, null));
  const documents = new SqliteDocumentRepository(connection);
  documents.save(document('notice-open'));
  documents.save(
    document('notice-open', {
      id: 'document-failed',
      label: 'Anexo indisponível',
      kind: 'anexo',
      originUrl: 'https://banca.example.org/anexo.pdf',
      finalUrl: null,
      status: 'failed',
      failureCode: 'network_error',
      failureDetail: 'Falha de rede',
      contentSha256: null,
      filePath: null,
      mimeType: null,
      byteSize: null,
      downloadedAt: null,
      lastAttemptAt: '2026-08-12T10:00:02.000Z',
    }),
  );
}

function queryService(
  connection: ReturnType<typeof openDatabase>,
  now = new Date('2026-08-12T12:00:00.000Z'),
) {
  return new QueryCatalogService(new SqliteCatalogQueryRepository(connection), {
    now: () => now,
  });
}

function seedSearchableDocument(
  connection: ReturnType<typeof openDatabase>,
  noticeId: string,
  documentId: string,
  text: string,
) {
  const catalog = new SqliteCatalogRepository(connection);
  catalog.upsertSource({
    id: 'pci',
    name: 'PCI Concursos',
    baseUrl: 'https://www.pciconcursos.com.br/',
    createdAt: '2026-08-12T10:00:00.000Z',
  });
  catalog.upsertNotice(notice(noticeId, 'open', '2026-08-31', 'SP'));
  const storedDocumentId = new SqliteDocumentRepository(connection).save(
    document(noticeId, {
      id: documentId,
      contentSha256: documentId.padEnd(64, 'a'),
      filePath: `documents/${noticeId}/${documentId}.pdf`,
    }),
  ).id;
  new SqliteDocumentTextExtractionRepository(connection).save({
    documentId: storedDocumentId,
    extractorVersion: 'pdfjs-dist/test',
    status: 'extracted',
    plainText: text,
    textSha256: documentId.padEnd(64, 'b'),
    pageCount: 1,
    extractedAt: '2026-08-12T10:00:00.000Z',
  });
  return storedDocumentId;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('QueryCatalogService', () => {
  it('returns an empty list with stable human and JSON output', () => {
    const connection = createDatabase();
    try {
      const service = queryService(connection);
      const result = service.list();
      expect(result).toEqual([]);
      expect(formatCatalogList(result)).toBe('Nenhum concurso encontrado.\n');
      expect(serializeCatalogList(result)).toBe('[]\n');
    } finally {
      connection.close();
    }
  });

  it('filters open and UF records and orders known deadlines before unknown deadlines', () => {
    const connection = createDatabase();
    try {
      seed(connection);
      const service = queryService(connection);

      expect(service.list().map((item) => item.id)).toEqual([
        'notice-closed',
        'notice-open',
        'notice-upcoming',
        'notice-unknown',
      ]);
      expect(service.list({ open: true }).map((item) => item.id)).toEqual(['notice-open']);
      expect(service.list({ uf: 'sp' }).map((item) => item.id)).toEqual([
        'notice-closed',
        'notice-open',
      ]);
      expect(() => service.list({ uf: 'São Paulo' })).toThrow(
        'UF deve conter exatamente duas letras',
      );

      expect(serializeCatalogList(service.list({ open: true }))).toBe(`[
  {
    "id": "notice-open",
    "organization": "Órgão notice-open",
    "title": "Concurso notice-open",
    "uf": "SP",
    "registrationStatus": "open",
    "registrationEnd": "2026-08-20",
    "sourceArticleUrl": "https://www.pciconcursos.com.br/noticias/notice-open",
    "lastSeenAt": "2026-08-12T11:00:00.000Z"
  }
]
`);
    } finally {
      connection.close();
    }
  });

  it('searches FTS fields and combines tags, UF, education, deadline, and PDF filters', () => {
    const connection = createDatabase();
    try {
      const catalog = new SqliteCatalogRepository(connection);
      catalog.upsertSource({
        id: 'pci',
        name: 'PCI Concursos',
        baseUrl: 'https://www.pciconcursos.com.br/',
        createdAt: '2026-08-12T10:00:00.000Z',
      });
      catalog.upsertNotice({
        ...notice('fts-title', 'open', '2026-08-20', 'SP'),
        title: 'Analista Orçamentário',
      });
      catalog.upsertNotice({
        ...notice('fts-organization', 'open', '2026-08-21', 'MG'),
        organization: 'Fundação Saúde',
        educationLevel: 'Médio',
      });
      catalog.upsertNotice({
        ...notice('fts-position', 'open', '2026-08-22', 'SP'),
        positions: [{ name: 'Desenvolvedor de Software' }],
      });
      catalog.upsertNotice({
        ...notice('fts-article', 'open', '2026-08-23', 'SP'),
      });
      catalog.upsertNotice({
        ...notice('fts-pdf', 'open', '2026-08-25', 'SP'),
      });
      new SqliteArticleSnapshotRepository(connection).save({
        id: 'snapshot-article',
        noticeId: 'fts-article',
        url: 'https://example.test/article',
        contentSha256: 'c'.repeat(64),
        htmlPath: 'raw/fts-article/c.html',
        plainText: 'A seleção tem vagas para Controle Interno.',
        publishedAt: null,
        fetchedAt: '2026-08-12T10:00:00.000Z',
        httpStatus: 200,
      });
      const documentId = new SqliteDocumentRepository(connection).save(
        document('fts-pdf', {
          id: 'fts-pdf-document',
          contentSha256: 'd'.repeat(64),
          filePath: 'documents/fts-pdf/d.pdf',
        }),
      ).id;
      new SqliteDocumentTextExtractionRepository(connection).save({
        documentId,
        extractorVersion: 'pdfjs-dist/test',
        status: 'extracted',
        plainText: 'O edital prevê atividade de perícia forense.',
        textSha256: 'e'.repeat(64),
        pageCount: 1,
        extractedAt: '2026-08-12T10:00:00.000Z',
      });
      const tags = new SqliteNoticeTagRepository(connection);
      tags.replaceRuleTags('fts-pdf', [
        {
          noticeId: 'fts-pdf',
          slug: 'area-ti',
          label: 'TI',
          category: 'area',
          ruleVersion: 'v1',
          source: 'article_rule',
          confidence: 0.9,
          evidence: 'tecnologia',
        },
        {
          noticeId: 'fts-pdf',
          slug: 'escolaridade-superior',
          label: 'Ensino superior',
          category: 'escolaridade',
          ruleVersion: 'v1',
          source: 'article_rule',
          confidence: 0.9,
          evidence: 'superior',
        },
      ]);
      const service = queryService(connection);

      expect(service.list({ search: 'analista orçamentário' }).map((item) => item.id)).toEqual([
        'fts-title',
      ]);
      expect(service.list({ search: 'fundacao' }).map((item) => item.id)).toEqual([
        'fts-organization',
      ]);
      expect(service.list({ search: 'desenvolvedor' }).map((item) => item.id)).toEqual([
        'fts-position',
      ]);
      expect(service.list({ search: 'controle interno' }).map((item) => item.id)).toEqual([
        'fts-article',
      ]);
      expect(service.list({ search: 'pericia forense' }).map((item) => item.id)).toEqual([
        'fts-pdf',
      ]);
      expect(
        service
          .list({
            search: 'pericia',
            uf: 'sp',
            education: 'superior',
            tags: ['escolaridade-superior', 'area-ti'],
            deadlineAfter: '2026-08-24',
            deadlineBefore: '2026-08-26',
            hasPdf: true,
          })
          .map((item) => item.id),
      ).toEqual(['fts-pdf']);
      expect(service.list({ hasPdf: true, tags: ['area-ti'] }).map((item) => item.id)).toEqual([
        'fts-pdf',
      ]);
      catalog.upsertNotice({
        ...notice('fts-position', 'open', '2026-08-22', 'SP'),
        positions: [{ name: 'Assistente Administrativo' }],
      });
      expect(service.list({ search: 'desenvolvedor' })).toEqual([]);
      expect(() => service.list({ sort: 'relevance' })).toThrow('exige --search');
      expect(() =>
        service.list({ deadlineAfter: '2026-08-30', deadlineBefore: '2026-08-20' }),
      ).toThrow('prazo inicial');
    } finally {
      connection.close();
    }
  });

  it('keeps FTS consistent after extraction/document/notice deletion and document moves', () => {
    const connection = createDatabase();
    try {
      const directDocumentId = seedSearchableDocument(
        connection,
        'delete-direct',
        'direct-document',
        'texto removido diretamente',
      );
      const service = queryService(connection);
      expect(service.list({ search: 'removido diretamente' }).map((item) => item.id)).toEqual([
        'delete-direct',
      ]);
      connection
        .prepare('DELETE FROM document_text_extractions WHERE document_id = ?')
        .run(directDocumentId);
      expect(service.list({ search: 'removido diretamente' })).toEqual([]);

      const cascadeDocumentId = seedSearchableDocument(
        connection,
        'delete-cascade',
        'cascade-document',
        'texto removido por cascata',
      );
      expect(service.list({ search: 'removido cascata' }).map((item) => item.id)).toEqual([
        'delete-cascade',
      ]);
      connection.prepare('DELETE FROM documents WHERE id = ?').run(cascadeDocumentId);
      expect(service.list({ search: 'removido cascata' })).toEqual([]);

      const catalog = new SqliteCatalogRepository(connection);
      catalog.upsertNotice({
        ...notice('reused-id', 'open', '2026-08-31', 'SP'),
        title: 'Texto antigo',
      });
      expect(service.list({ search: 'antigo' }).map((item) => item.id)).toEqual(['reused-id']);
      connection.prepare('DELETE FROM notices WHERE id = ?').run('reused-id');
      expect(
        connection
          .prepare('SELECT COUNT(*) FROM notice_search WHERE notice_id = ?')
          .pluck()
          .get('reused-id'),
      ).toBe(0);
      catalog.upsertNotice({
        ...notice('reused-id', 'open', '2026-08-31', 'SP'),
        title: 'Texto novo',
      });
      expect(service.list({ search: 'antigo' })).toEqual([]);
      expect(service.list({ search: 'novo' }).map((item) => item.id)).toEqual(['reused-id']);
      expect(
        connection
          .prepare('SELECT COUNT(*) FROM notice_search WHERE notice_id = ?')
          .pluck()
          .get('reused-id'),
      ).toBe(1);

      const moveDocumentId = seedSearchableDocument(
        connection,
        'move-origin',
        'move-document',
        'texto transferido',
      );
      catalog.upsertNotice(notice('move-destination', 'open', '2026-08-31', 'SP'));
      connection
        .prepare('UPDATE documents SET notice_id = ? WHERE id = ?')
        .run('move-destination', moveDocumentId);
      expect(service.list({ search: 'transferido' }).map((item) => item.id)).toEqual([
        'move-destination',
      ]);
    } finally {
      connection.close();
    }
  });

  it('repairs stale FTS text when upgrading a database already at migration 005', () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'upgrade.sqlite'));
    try {
      connection.exec(`
        CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
      `);
      const migrations = [
        initialMigration,
        documentOriginTypeMigration,
        documentUrlRevisionsMigration,
        documentTextExtractionsMigration,
        noticeSearchFtsMigration,
      ];
      for (const migration of migrations) {
        migration.up(connection);
        connection
          .prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)')
          .run(migration.id, '2026-08-12T00:00:00.000Z');
      }
      const documentId = seedSearchableDocument(
        connection,
        'upgrade-notice',
        'upgrade-document',
        'fantasma legado',
      );
      const service = queryService(connection);
      connection.prepare('DELETE FROM documents WHERE id = ?').run(documentId);
      expect(service.list({ search: 'fantasma legado' }).map((item) => item.id)).toEqual([
        'upgrade-notice',
      ]);

      expect(runMigrations(connection)).toEqual([
        '006-notice-search-deletion-integrity',
        '007-interest-profiles',
        '008-source-observability',
        '009-seed-registry',
        '010-access-policy-audit',
        '011-seed-history-and-automation',
        '012-authorized-seed-sync',
        '013-seed-sync-candidate-aliases',
      ]);
      expect(service.list({ search: 'fantasma legado' })).toEqual([]);
    } finally {
      connection.close();
    }
  });

  it('shows positions, documents, and failures in a stable detail structure', () => {
    const connection = createDatabase();
    try {
      seed(connection);
      const service = queryService(connection);
      const result = service.show('notice-open');
      expect(result).toMatchObject({
        id: 'notice-open',
        positions: [expect.objectContaining({ name: 'Cargo notice-open' })],
        documents: expect.arrayContaining([
          expect.objectContaining({ status: 'downloaded', label: 'Edital de abertura' }),
          expect.objectContaining({ status: 'failed', failureCode: 'network_error' }),
        ]),
      });
      expect(result).toBeDefined();
      expect(result!.documents.map((document) => document.id)).toEqual([
        'document-downloaded',
        'document-failed',
      ]);
      expect(JSON.parse(serializeCatalogDetails(result!))).toMatchObject({
        id: 'notice-open',
        failures: [expect.objectContaining({ label: 'Anexo indisponível', status: 'failed' })],
      });
      expect(formatCatalogDetails(result!)).toContain(
        'Falhas:\n- Anexo indisponível: network_error',
      );
      expect(service.show('missing')).toBeUndefined();
    } finally {
      connection.close();
    }
  });

  it('recalculates registration status for filters and output with inclusive São Paulo dates', () => {
    const connection = createDatabase();
    try {
      const catalog = new SqliteCatalogRepository(connection);
      catalog.upsertSource({
        id: 'pci',
        name: 'PCI Concursos',
        baseUrl: 'https://www.pciconcursos.com.br/',
        createdAt: '2026-08-12T10:00:00.000Z',
      });
      catalog.upsertNotice({
        ...notice('stored-upcoming', 'upcoming', '2026-08-20', 'SP'),
        registrationStart: '2026-08-12',
      });
      catalog.upsertNotice({
        ...notice('stored-open-ended', 'open', '2026-08-11', 'SP'),
        registrationStart: '2026-08-01',
      });
      catalog.upsertNotice({
        ...notice('starts-today', 'upcoming', '2026-08-20', 'SP'),
        registrationStart: '2026-08-12',
      });
      catalog.upsertNotice({
        ...notice('ends-today', 'open', '2026-08-12', 'SP'),
        registrationStart: '2026-08-01',
      });
      const service = queryService(connection, new Date('2026-08-12T15:00:00.000Z'));

      expect(service.list({ open: true }).map((item) => item.id)).toEqual([
        'ends-today',
        'starts-today',
        'stored-upcoming',
      ]);
      expect(service.list().find((item) => item.id === 'stored-upcoming')).toMatchObject({
        registrationStatus: 'open',
      });
      expect(service.show('stored-upcoming')).toMatchObject({ registrationStatus: 'open' });
      expect(service.list().find((item) => item.id === 'stored-open-ended')).toMatchObject({
        registrationStatus: 'closed',
      });
    } finally {
      connection.close();
    }
  });

  it('uses America/Sao_Paulo across the midnight boundary', () => {
    const connection = createDatabase();
    try {
      const catalog = new SqliteCatalogRepository(connection);
      catalog.upsertSource({
        id: 'pci',
        name: 'PCI Concursos',
        baseUrl: 'https://www.pciconcursos.com.br/',
        createdAt: '2026-08-11T10:00:00.000Z',
      });
      catalog.upsertNotice({
        ...notice('rollover', 'open', '2026-08-11', 'SP'),
        registrationStart: '2026-08-11',
      });

      expect(
        queryService(connection, new Date('2026-08-12T02:59:59.000Z'))
          .list({ open: true })
          .map((item) => item.id),
      ).toEqual(['rollover']);
      expect(
        queryService(connection, new Date('2026-08-12T03:00:00.000Z')).show('rollover'),
      ).toMatchObject({ registrationStatus: 'closed' });
    } finally {
      connection.close();
    }
  });
});
