import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test as base, type Page } from '@playwright/test';

import { startLocalWebServer } from '../src/web-server.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteArticleSnapshotRepository,
  SqliteCatalogRepository,
  SqliteDocumentRepository,
  SqliteInterestProfileRepository,
  SqliteNoticeTagRepository,
  SqliteSeedRepository,
} from '../src/infrastructure/sqlite/repositories.js';

type GuiFixtures = {
  appUrl: string;
  browserHealth: void;
};

export const test = base.extend<GuiFixtures>({
  appUrl: async ({ browserName }, use) => {
    expect(browserName).toBe('chromium');
    const directory = mkdtempSync(join(tmpdir(), 'exam-finder-visual-'));
    const databasePath = join(directory, 'catalog.sqlite');
    seedVisualDatabase(databasePath);
    const server = await startLocalWebServer({ dataDir: directory, databasePath }, 0);
    try {
      await use(server.url);
    } finally {
      await server.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
  browserHealth: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
      page.on('console', (message) => {
        if (
          message.type() === 'error' &&
          !message
            .text()
            .startsWith('Failed to load resource: the server responded with a status of 400')
        ) {
          errors.push(`console: ${message.text()}`);
        }
      });
      page.on('requestfailed', (request) =>
        errors.push(`requestfailed: ${request.method()} ${request.url()}`),
      );
      page.on('response', (response) => {
        const expectedInvalidPreview =
          response.status() === 400 && new URL(response.url()).pathname === '/api/seeds/preview';
        if (response.status() >= 400 && !expectedInvalidPreview) {
          errors.push(`response: ${response.status()} ${response.url()}`);
        }
      });
      await use();
      expect(errors, 'A GUI não deve produzir erros de navegador ou de transporte.').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
}

function seedVisualDatabase(databasePath: string): void {
  const connection = openDatabase(databasePath);
  try {
    runMigrations(connection);
    const catalog = new SqliteCatalogRepository(connection);
    const documents = new SqliteDocumentRepository(connection);
    const articles = new SqliteArticleSnapshotRepository(connection);
    const tags = new SqliteNoticeTagRepository(connection);
    const profiles = new SqliteInterestProfileRepository(connection);
    const seeds = new SqliteSeedRepository(connection);
    const observedAt = '2026-08-13T12:00:00.000Z';

    catalog.upsertSource({
      id: 'visual-source',
      name: 'Fonte de demonstração',
      baseUrl: 'https://editais.example.test/',
      createdAt: observedAt,
    });

    const openNoticeId = catalog.upsertNotice({
      id: 'visual-open-notice',
      sourceId: 'visual-source',
      externalId: 'visual-open',
      organization: 'Universidade Estadual de Exemplo',
      title: 'Analista de Sistemas — edital 2026',
      summary: 'Concurso para profissionais de tecnologia da informação.',
      educationLevel: 'Superior',
      vacanciesSalaryRaw: '12 vagas · até R$ 9.500,00',
      region: 'Sudeste',
      uf: 'SP',
      registrationStart: '2026-08-01',
      registrationEnd: '2026-08-31',
      sourceOpenFlag: true,
      registrationStatus: 'open',
      sourceArticleUrl: 'https://editais.example.test/analista-2026',
      officialUrl: 'https://universidade.example.test/concursos/2026',
      sourceUpdatedAt: observedAt,
      firstSeenAt: observedAt,
      lastSeenAt: observedAt,
      rawJson: '{}',
      positions: [{ name: 'Analista de Sistemas' }, { name: 'Especialista em Segurança' }],
    });
    const upcomingNoticeId = catalog.upsertNotice({
      id: 'visual-upcoming-notice',
      sourceId: 'visual-source',
      externalId: 'visual-upcoming',
      organization: 'Fundação de Amparo à Pesquisa',
      title: 'Bolsas de pesquisa e inovação',
      summary: 'Chamada para projetos de pesquisa aplicada.',
      educationLevel: 'Pós-graduação',
      vacanciesSalaryRaw: '30 bolsas',
      region: 'Sudeste',
      uf: 'RJ',
      registrationStart: '2026-09-01',
      registrationEnd: '2026-09-30',
      sourceOpenFlag: false,
      registrationStatus: 'upcoming',
      sourceArticleUrl: 'https://editais.example.test/bolsas-2026',
      officialUrl: null,
      sourceUpdatedAt: observedAt,
      firstSeenAt: observedAt,
      lastSeenAt: observedAt,
      rawJson: '{}',
      positions: [{ name: 'Pesquisador bolsista' }],
    });
    const closedNoticeId = catalog.upsertNotice({
      id: 'visual-closed-notice',
      sourceId: 'visual-source',
      externalId: 'visual-closed',
      organization: 'Instituto Federal de Exemplo',
      title: 'Professor substituto',
      summary: 'Processo seletivo encerrado.',
      educationLevel: 'Superior',
      vacanciesSalaryRaw: '4 vagas',
      region: 'Sul',
      uf: 'PR',
      registrationStart: '2026-07-01',
      registrationEnd: '2026-07-20',
      sourceOpenFlag: false,
      registrationStatus: 'closed',
      sourceArticleUrl: 'https://editais.example.test/professor-2026',
      officialUrl: null,
      sourceUpdatedAt: observedAt,
      firstSeenAt: observedAt,
      lastSeenAt: observedAt,
      rawJson: '{}',
      positions: [{ name: 'Professor de Matemática' }],
    });

    documents.save({
      id: 'visual-document-downloaded',
      noticeId: openNoticeId,
      kind: 'edital',
      label: 'Edital de abertura',
      originType: 'remote',
      originUrl: 'https://universidade.example.test/documentos/edital.pdf',
      finalUrl: 'https://universidade.example.test/documentos/edital.pdf',
      originHost: 'universidade.example.test',
      status: 'downloaded',
      failureCode: null,
      failureDetail: null,
      contentSha256: 'visual-document-sha256',
      filePath: 'documents/visual-open/visual-document-sha256.pdf',
      mimeType: 'application/pdf',
      byteSize: 42_000,
      discoveredAt: observedAt,
      downloadedAt: observedAt,
      lastAttemptAt: observedAt,
    });
    documents.save({
      id: 'visual-document-pending',
      noticeId: upcomingNoticeId,
      kind: 'edital',
      label: 'Chamada pública',
      originType: 'remote',
      originUrl: 'https://editais.example.test/bolsas-2026.pdf',
      finalUrl: null,
      originHost: 'editais.example.test',
      status: 'pending_manual',
      failureCode: 'manual_required',
      failureDetail: 'Documento disponível apenas para captura manual.',
      contentSha256: null,
      filePath: null,
      mimeType: null,
      byteSize: null,
      discoveredAt: observedAt,
      downloadedAt: null,
      lastAttemptAt: null,
    });
    documents.save({
      id: 'visual-document-rejected',
      noticeId: closedNoticeId,
      kind: 'retificacao',
      label: 'Retificação',
      originType: 'remote',
      originUrl: 'https://editais.example.test/professor-retificacao.pdf',
      finalUrl: null,
      originHost: 'editais.example.test',
      status: 'rejected',
      failureCode: 'robots_disallowed',
      failureDetail: 'A rota foi bloqueada pela política de acesso.',
      contentSha256: null,
      filePath: null,
      mimeType: null,
      byteSize: null,
      discoveredAt: observedAt,
      downloadedAt: null,
      lastAttemptAt: observedAt,
    });

    articles.save({
      id: 'visual-article',
      noticeId: openNoticeId,
      url: 'https://editais.example.test/analista-2026',
      contentSha256: 'visual-article-sha256',
      htmlPath: 'raw/visual-open/visual-article-sha256.html',
      plainText:
        'A Universidade Estadual de Exemplo recebe inscrições para Analista de Sistemas e Especialista em Segurança.',
      publishedAt: '2026-08-10T12:00:00.000Z',
      fetchedAt: observedAt,
      httpStatus: 200,
    });
    tags.replaceRuleTags(openNoticeId, [
      {
        noticeId: openNoticeId,
        slug: 'ti',
        label: 'Tecnologia da Informação',
        category: 'area',
        ruleVersion: 'visual/v1',
        source: 'article_rule',
        confidence: 1,
        evidence: 'Analista de Sistemas',
      },
      {
        noticeId: openNoticeId,
        slug: 'superior',
        label: 'Nível superior',
        category: 'education',
        ruleVersion: 'visual/v1',
        source: 'article_rule',
        confidence: 1,
        evidence: 'profissionais de tecnologia',
      },
    ]);
    profiles.save(
      {
        name: 'TI — Sudeste',
        criteria: { ufs: ['SP', 'RJ'], education: 'Superior', terms: ['analista'] },
      },
      observedAt,
    );

    const seedV1 = {
      version: 'seed/v1' as const,
      id: 'visual-academic-seed',
      name: 'Editais acadêmicos',
      type: 'listing_page' as const,
      startUrl: 'https://editais.example.test/abertos',
      allowedHosts: ['editais.example.test'],
      selectors: {
        item: '.opportunity',
        title: '.title',
        detailLink: '.detail',
        date: '.deadline',
        documentLinks: '.document',
      },
      includePatterns: ['mestrado'],
      excludePatterns: ['encerrado'],
      maxPages: 1,
      maxDepth: 0,
      minIntervalMs: 1_000,
      concurrency: 1,
      maxResponseBytes: 100_000,
    };
    seeds.save(seedV1, 'visual-fixture', 'active', '2026-08-13T12:00:00.000Z', null);
    seeds.save(
      {
        ...seedV1,
        name: 'Editais acadêmicos revisados',
        includePatterns: ['mestrado', 'doutorado'],
      },
      'visual-fixture',
      'active',
      '2026-08-13T12:05:00.000Z',
      null,
    );
  } finally {
    connection.close();
  }
}
