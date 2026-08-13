import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { CapturePciArticleService } from '../src/application/capture-pci-article.js';
import { RetryDocumentsService } from '../src/application/retry-documents.js';
import { DocumentResolver } from '../src/application/resolve-documents.js';
import { SyncPciService } from '../src/application/sync-pci.js';
import type { DocumentInput } from '../src/domain/document.js';
import { ImportPciDiscoveryService } from '../src/application/import-pci-discovery.js';
import { PciArticleHttpClient } from '../src/infrastructure/http/polite-http-client.js';
import { PciDiscoveryAdapter } from '../src/infrastructure/pci/discovery.js';
import { PciMcpClient } from '../src/infrastructure/pci/mcp-client.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteArticleSnapshotRepository,
  SqliteCatalogRepository,
  SqliteDocumentRepository,
  SqliteSyncRunRepository,
} from '../src/infrastructure/sqlite/repositories.js';
import { RawArticleArchive } from '../src/infrastructure/storage/raw-article-archive.js';
import { RawSyncPayloadArchive } from '../src/infrastructure/storage/raw-sync-payload-archive.js';
import type { SafePdfDownloader, SavedPdf } from '../src/infrastructure/documents/safe-pdf.js';
import type { InterestProfile } from '../src/domain/interest-profile.js';

const temporaryDirectories: string[] = [];
const fixturePath = fileURLToPath(
  new URL('./fixtures/mcp/listar-concursos.sample.json', import.meta.url),
);
const articleFixturePath = fileURLToPath(
  new URL('./fixtures/articles/layout-article.html', import.meta.url),
);

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-sync-'));
  temporaryDirectories.push(directory);
  return directory;
}

function listingPayload(): unknown {
  const payload = JSON.parse(readFileSync(fixturePath, 'utf8')) as {
    data: Array<{ noticia: { link: string } }>;
  };
  return {
    ...payload,
    data: payload.data.map((item, index) => ({
      ...item,
      noticia: {
        ...item.noticia,
        link: `https://www.pciconcursos.com.br/noticias/exemplo-${index + 1}`,
      },
    })),
  };
}

function createMcpClient(payload: unknown): PciMcpClient {
  let requestId = 0;
  const tools = [
    { name: 'listar_concursos', description: 'Lista concursos', inputSchema: { type: 'object' } },
  ];
  return new PciMcpClient({
    fetchFn: async (_input, init) => {
      const request = JSON.parse(String(init?.body)) as { id?: number; method: string };
      requestId += 1;
      if (request.method === 'notifications/initialized')
        return new Response(null, { status: 202 });
      if (request.method === 'initialize') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: request.id,
            result: { protocolVersion: '2025-06-18', capabilities: {} },
          }),
          { headers: { 'mcp-session-id': 'sync-test' } },
        );
      }
      if (request.method === 'tools/list') {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { tools } }));
      }
      if (request.method === 'tools/call') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: request.id,
            result: { content: [{ type: 'text', text: JSON.stringify(payload) }] },
          }),
        );
      }
      throw new Error(`Método MCP inesperado #${requestId}: ${request.method}`);
    },
  });
}

function fakeDownloader(shouldFail = false): SafePdfDownloader {
  return {
    download: async (noticeId: string): Promise<SavedPdf> => {
      if (shouldFail) throw new Error('falha de documento simulada');
      return {
        finalUrl: `https://banca.example.org/${noticeId}.pdf`,
        originHost: 'banca.example.org',
        contentSha256: `hash-${noticeId}`,
        relativePath: `documents/${noticeId}/hash-${noticeId}.pdf`,
        mimeType: 'application/pdf',
        byteSize: 12,
      };
    },
    fetchOfficialPage: async () => '<html></html>',
  } as unknown as SafePdfDownloader;
}

function createSyncService(
  directory: string,
  options: {
    failArticle?: string;
    failDocuments?: boolean;
    protectedDocument?: boolean;
    now?: () => Date;
    payload?: unknown;
  } = {},
): {
  service: SyncPciService;
  connection: ReturnType<typeof openDatabase>;
  articleRequests: string[];
} {
  const connection = openDatabase(join(directory, 'catalog.sqlite'));
  runMigrations(connection);
  const now = options.now ?? (() => new Date('2026-08-12T12:00:00.000Z'));
  const articleRequests: string[] = [];
  const articleClient = new PciArticleHttpClient({
    minRequestIntervalMs: 0,
    fetchFn: async (input) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /noticias/\n');
      articleRequests.push(url);
      if (url === options.failArticle) throw new Error('falha HTTP simulada');
      const article = readFileSync(articleFixturePath, 'utf8');
      const withProtectedDocument = options.protectedDocument
        ? article.replace(
            '</article>',
            '<a class="edital-pdf-link" title="Edital protegido no PCI">Edital protegido</a></article>',
          )
        : article;
      return new Response(withProtectedDocument);
    },
  });
  const catalog = new SqliteCatalogRepository(connection);
  const documents = new SqliteDocumentRepository(connection);
  const service = new SyncPciService(
    catalog,
    new SqliteSyncRunRepository(connection),
    new PciDiscoveryAdapter(createMcpClient(options.payload ?? listingPayload())),
    new ImportPciDiscoveryService(catalog, { now }),
    new RawSyncPayloadArchive(directory),
    new CapturePciArticleService(
      articleClient,
      new SqliteArticleSnapshotRepository(connection),
      new RawArticleArchive(directory),
      now,
    ),
    new DocumentResolver(documents, fakeDownloader(options.failDocuments), undefined, now),
    now,
  );
  return { service, connection, articleRequests };
}

function failedDocument(noticeId: string, overrides: Partial<DocumentInput> = {}): DocumentInput {
  return {
    noticeId,
    kind: 'edital',
    label: 'Edital com falha',
    originType: 'remote',
    originUrl: 'https://banca.example.org/edital.pdf',
    finalUrl: null,
    originHost: 'banca.example.org',
    status: 'failed',
    failureCode: 'network_error',
    failureDetail: 'falha anterior',
    contentSha256: null,
    filePath: null,
    mimeType: null,
    byteSize: null,
    discoveredAt: '2026-08-12T00:00:00.000Z',
    downloadedAt: null,
    lastAttemptAt: '2026-08-12T00:00:00.000Z',
    ...overrides,
  };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('SyncPciService', () => {
  it('orchestrates fake MCP and HTTP clients, archives payloads, and is idempotent', async () => {
    const directory = temporaryDirectory();
    const { service, connection, articleRequests } = createSyncService(directory);
    try {
      const first = await service.sync();
      const second = await service.sync();

      expect(first).toMatchObject({
        status: 'succeeded',
        discoveredCount: 3,
        savedCount: 3,
        newCount: 3,
        updatedCount: 0,
        downloadedCount: 3,
        pendingManualCount: 0,
        failedCount: 0,
      });
      expect(first.rawPayloadPath).toMatch(/^raw\/sync\/pci\/[a-f0-9]{64}\.json$/);
      expect(readFileSync(join(directory, ...first.rawPayloadPath!.split('/')), 'utf8')).toContain(
        '900001',
      );
      expect(second).toMatchObject({
        status: 'succeeded',
        newCount: 0,
        updatedCount: 3,
        downloadedCount: 0,
        pendingManualCount: 0,
        failedCount: 0,
      });
      expect(articleRequests).toHaveLength(6);
      expect(connection.prepare('SELECT COUNT(*) AS count FROM notices').get()).toEqual({
        count: 3,
      });
      expect(connection.prepare('SELECT COUNT(*) AS count FROM article_snapshots').get()).toEqual({
        count: 3,
      });
      expect(connection.prepare('SELECT COUNT(*) AS count FROM documents').get()).toEqual({
        count: 3,
      });
      expect(
        connection
          .prepare(
            'SELECT status, discovered_count, downloaded_count FROM sync_runs ORDER BY downloaded_count',
          )
          .all(),
      ).toEqual([
        { status: 'succeeded', discovered_count: 3, downloaded_count: 0 },
        { status: 'succeeded', discovered_count: 3, downloaded_count: 3 },
      ]);
    } finally {
      connection.close();
    }
  });

  it('continues after an individual article failure and supports metadata-only mode', async () => {
    const directory = temporaryDirectory();
    const failedUrl = 'https://www.pciconcursos.com.br/noticias/exemplo-2';
    const { service, connection, articleRequests } = createSyncService(directory, {
      failArticle: failedUrl,
    });
    try {
      const result = await service.sync();
      expect(result).toMatchObject({ status: 'partial', downloadedCount: 2, failedCount: 1 });
      expect(articleRequests).toContain(failedUrl);

      const metadataDirectory = temporaryDirectory();
      const metadata = createSyncService(metadataDirectory);
      try {
        await expect(metadata.service.sync({ metadataOnly: true })).resolves.toMatchObject({
          status: 'succeeded',
          downloadedCount: 0,
        });
        expect(metadata.articleRequests).toEqual([]);
      } finally {
        metadata.connection.close();
      }
    } finally {
      connection.close();
    }
  });

  it('persists all discovered metadata but captures only profile-matching notices', async () => {
    const directory = temporaryDirectory();
    const { service, connection, articleRequests } = createSyncService(directory);
    const profile: InterestProfile = {
      id: 'profile-ti-sp',
      name: 'TI SP superior',
      criteria: { ufs: ['SP'], education: 'Superior', terms: ['analista'] },
      createdAt: '2026-08-12T00:00:00.000Z',
      updatedAt: '2026-08-12T00:00:00.000Z',
    };
    try {
      await expect(service.sync({ profile })).resolves.toMatchObject({
        status: 'succeeded',
        discoveredCount: 3,
        savedCount: 3,
        eligibleCaptureCount: 1,
        skippedCaptureCount: 2,
        profileName: 'TI SP superior',
        downloadedCount: 1,
      });
      expect(articleRequests).toEqual(['https://www.pciconcursos.com.br/noticias/exemplo-1']);
      expect(connection.prepare('SELECT COUNT(*) FROM notices').pluck().get()).toBe(3);
      expect(connection.prepare('SELECT COUNT(*) FROM article_snapshots').pluck().get()).toBe(1);
    } finally {
      connection.close();
    }
  });

  it('does not capture PCI items when a profile requires a document type not yet associated', async () => {
    const directory = temporaryDirectory();
    const { service, connection, articleRequests } = createSyncService(directory);
    const profile: InterestProfile = {
      id: 'profile-edital',
      name: 'Analista com edital',
      criteria: {
        ufs: [],
        education: null,
        terms: ['analista'],
        documentKinds: ['edital'],
      },
      createdAt: '2026-08-12T00:00:00.000Z',
      updatedAt: '2026-08-12T00:00:00.000Z',
    };
    try {
      await expect(service.sync({ profile })).resolves.toMatchObject({
        status: 'succeeded',
        savedCount: 3,
        eligibleCaptureCount: 0,
        skippedCaptureCount: 3,
        downloadedCount: 0,
      });
      expect(articleRequests).toEqual([]);
    } finally {
      connection.close();
    }
  });

  it('rejects combining a selective profile with metadata-only mode', async () => {
    const directory = temporaryDirectory();
    const { service, connection } = createSyncService(directory);
    const profile: InterestProfile = {
      id: 'profile-001',
      name: 'Analista',
      criteria: { ufs: [], education: null, terms: ['analista'] },
      createdAt: '2026-08-12T00:00:00.000Z',
      updatedAt: '2026-08-12T00:00:00.000Z',
    };
    try {
      await expect(service.sync({ profile, metadataOnly: true })).rejects.toThrow('Não combine');
      expect(connection.prepare('SELECT COUNT(*) FROM sources').pluck().get()).toBe(0);
      expect(connection.prepare('SELECT COUNT(*) FROM sync_runs').pluck().get()).toBe(0);
    } finally {
      connection.close();
    }
  });

  it('reports new, updated, downloaded, pending, and failed counters explicitly', async () => {
    const directory = temporaryDirectory();
    const { service, connection } = createSyncService(directory, { protectedDocument: true });
    try {
      await expect(service.sync()).resolves.toMatchObject({
        status: 'succeeded',
        discoveredCount: 3,
        newCount: 3,
        updatedCount: 0,
        downloadedCount: 3,
        pendingManualCount: 3,
        failedCount: 0,
      });
    } finally {
      connection.close();
    }
  });

  it('closes the sync run as partial when cancellation is requested before work starts', async () => {
    const directory = temporaryDirectory();
    const { service, connection } = createSyncService(directory);
    const controller = new AbortController();
    controller.abort();
    try {
      await expect(service.sync({ signal: controller.signal })).resolves.toMatchObject({
        status: 'partial',
        discoveredCount: 0,
        errorSummary: expect.stringContaining('SIGINT'),
      });
      expect(connection.prepare('SELECT status FROM sync_runs').pluck().get()).toBe('partial');
    } finally {
      connection.close();
    }
  });

  it('marks document failures as partial and promotes the same records on a later success', async () => {
    const directory = temporaryDirectory();
    const failing = createSyncService(directory, { failDocuments: true });
    let failedIds: string[] = [];
    try {
      const first = await failing.service.sync();
      failedIds = failing.connection
        .prepare("SELECT id FROM documents WHERE status = 'failed' ORDER BY id")
        .pluck()
        .all() as string[];
      expect(first).toMatchObject({
        status: 'partial',
        downloadedCount: 0,
        failedCount: 3,
        errorSummary: expect.any(String),
      });
      expect(failedIds).toHaveLength(3);
    } finally {
      failing.connection.close();
    }

    const succeeding = createSyncService(directory);
    try {
      await expect(succeeding.service.sync()).resolves.toMatchObject({
        status: 'succeeded',
        downloadedCount: 3,
        failedCount: 0,
      });
      expect(
        succeeding.connection
          .prepare("SELECT id FROM documents WHERE status = 'downloaded' ORDER BY id")
          .pluck()
          .all(),
      ).toEqual(failedIds);
      expect(
        succeeding.connection
          .prepare("SELECT COUNT(*) FROM documents WHERE status = 'failed'")
          .pluck()
          .get(),
      ).toBe(0);
      expect(succeeding.connection.prepare('SELECT COUNT(*) FROM documents').pluck().get()).toBe(3);
    } finally {
      succeeding.connection.close();
    }
  });

  it('freezes the registration clock at the beginning of the sync batch', async () => {
    const payload = JSON.parse(JSON.stringify(listingPayload())) as {
      data: Array<{ datas: { inicio: string; fim: string } }>;
    };
    for (const item of payload.data) {
      item.datas.inicio = '2026-08-13';
      item.datas.fim = '2026-08-13';
    }
    let calls = 0;
    const beforeMidnight = new Date('2026-08-12T23:59:59-03:00');
    const afterMidnight = new Date('2026-08-13T00:00:01-03:00');
    const directory = temporaryDirectory();
    const { service, connection } = createSyncService(directory, {
      payload,
      now: () => {
        calls += 1;
        return calls === 1 ? beforeMidnight : afterMidnight;
      },
    });
    try {
      await service.sync({ metadataOnly: true });
      expect(
        connection
          .prepare('SELECT registration_status FROM notices ORDER BY external_id')
          .pluck()
          .all(),
      ).toEqual(['upcoming', 'upcoming', 'upcoming']);
    } finally {
      connection.close();
    }
  });
});

describe('RetryDocumentsService', () => {
  it('retries only failed remote documents and updates the same record', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const catalog = new SqliteCatalogRepository(connection);
      catalog.upsertSource({
        id: 'pci',
        name: 'PCI',
        baseUrl: 'https://www.pciconcursos.com.br/',
        createdAt: '2026-08-12T00:00:00.000Z',
      });
      const noticeId = catalog.upsertNotice({
        sourceId: 'pci',
        externalId: 'retry-001',
        organization: 'Órgão',
        title: 'Concurso',
        summary: null,
        educationLevel: null,
        vacanciesSalaryRaw: null,
        region: null,
        uf: null,
        registrationStart: null,
        registrationEnd: null,
        sourceOpenFlag: null,
        registrationStatus: 'unknown',
        sourceArticleUrl: 'https://www.pciconcursos.com.br/noticias/retry-001',
        officialUrl: null,
        sourceUpdatedAt: null,
        firstSeenAt: '2026-08-12T00:00:00.000Z',
        lastSeenAt: '2026-08-12T00:00:00.000Z',
        rawJson: '{}',
        positions: [],
      });
      const documents = new SqliteDocumentRepository(connection);
      const retryId = documents.save(failedDocument(noticeId)).id;
      documents.save(
        failedDocument(noticeId, {
          label: 'Manual',
          originUrl: null,
          status: 'pending_manual',
          failureCode: 'pci_protected_document',
        }),
      );
      documents.save(
        failedDocument(noticeId, {
          label: 'Rejeitado',
          originUrl: 'http://127.0.0.1/edital.pdf',
          status: 'rejected',
          failureCode: 'private_host',
        }),
      );

      const result = await new RetryDocumentsService(
        documents,
        fakeDownloader(),
        () => new Date('2026-08-12T12:00:00.000Z'),
      ).retry();

      expect(result).toEqual({
        eligibleCount: 1,
        downloadedCount: 1,
        failedCount: 0,
        cancelled: false,
      });
      expect(documents.listByNoticeId(noticeId)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: retryId,
            status: 'downloaded',
            contentSha256: `hash-${noticeId}`,
          }),
          expect.objectContaining({ status: 'pending_manual' }),
          expect.objectContaining({ status: 'rejected' }),
        ]),
      );
      expect(documents.listByNoticeId(noticeId)).toHaveLength(3);
    } finally {
      connection.close();
    }
  });
});
