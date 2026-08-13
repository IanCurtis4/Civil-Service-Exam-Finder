import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { CapturePciArticleService } from '../src/application/capture-pci-article.js';
import type { FetchedHtml } from '../src/infrastructure/http/polite-http-client.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteArticleSnapshotRepository,
  SqliteCatalogRepository,
} from '../src/infrastructure/sqlite/repositories.js';
import { RawArticleArchive } from '../src/infrastructure/storage/raw-article-archive.js';

const temporaryDirectories: string[] = [];
const articleUrl = 'https://www.pciconcursos.com.br/noticias/exemplo';

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-article-'));
  temporaryDirectories.push(directory);
  return directory;
}

function setup() {
  const directory = temporaryDirectory();
  const connection = openDatabase(join(directory, 'catalog.sqlite'));
  runMigrations(connection);
  const catalog = new SqliteCatalogRepository(connection);
  catalog.upsertSource({
    id: 'pci',
    name: 'PCI Concursos',
    baseUrl: 'https://www.pciconcursos.com.br/',
    createdAt: '2026-08-11T00:00:00.000Z',
  });
  const noticeId = catalog.upsertNotice({
    id: 'notice-001',
    sourceId: 'pci',
    externalId: 'external-001',
    organization: 'Órgão de teste',
    title: 'Notícia de teste',
    summary: null,
    educationLevel: null,
    vacanciesSalaryRaw: null,
    region: null,
    uf: null,
    registrationStart: null,
    registrationEnd: null,
    sourceOpenFlag: null,
    registrationStatus: 'unknown',
    sourceArticleUrl: articleUrl,
    officialUrl: null,
    sourceUpdatedAt: null,
    firstSeenAt: '2026-08-11T00:00:00.000Z',
    lastSeenAt: '2026-08-11T00:00:00.000Z',
    rawJson: '{}',
    positions: [],
  });
  return { connection, directory, noticeId };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('article snapshots', () => {
  it('archives a snapshot by hash, deduplicates equal HTML, and preserves a new version', async () => {
    const { connection, directory, noticeId } = setup();
    try {
      const responses: FetchedHtml[] = [
        {
          url: articleUrl,
          status: 200,
          html: '<article class="news-article"><h1>Versão um</h1><p>Conteúdo um</p></article>',
        },
        {
          url: articleUrl,
          status: 200,
          html: '<article class="news-article"><h1>Versão um</h1><p>Conteúdo um</p></article>',
        },
        {
          url: articleUrl,
          status: 200,
          html: '<article class="news-article"><h1>Versão dois</h1><p>Conteúdo dois</p></article>',
        },
      ];
      const service = new CapturePciArticleService(
        {
          fetchArticle: async () => {
            const response = responses.shift();
            if (response === undefined) {
              throw new Error('resposta inesperada');
            }
            return response;
          },
        },
        new SqliteArticleSnapshotRepository(connection),
        new RawArticleArchive(join(directory, 'data')),
        () => new Date('2026-08-11T12:00:00.000Z'),
      );

      const first = await service.capture(noticeId, articleUrl);
      const repeated = await service.capture(noticeId, articleUrl);
      const revised = await service.capture(noticeId, articleUrl);
      const snapshots = new SqliteArticleSnapshotRepository(connection).listByNoticeId(noticeId);

      expect(first.inserted).toBe(true);
      expect(repeated).toMatchObject({ snapshotId: first.snapshotId, inserted: false });
      expect(revised.inserted).toBe(true);
      expect(snapshots).toHaveLength(2);
      expect(new Set(snapshots.map((snapshot) => snapshot.contentSha256)).size).toBe(2);
      for (const snapshot of snapshots) {
        expect(
          readFileSync(join(directory, 'data', ...snapshot.htmlPath.split('/')), 'utf8'),
        ).toContain(snapshot.plainText.includes('dois') ? 'Versão dois' : 'Versão um');
      }
    } finally {
      connection.close();
    }
  });
});
