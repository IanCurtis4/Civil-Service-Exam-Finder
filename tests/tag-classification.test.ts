import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ClassifyNoticeTagsService } from '../src/application/classify-notice-tags.js';
import { classifyNoticeTags, normalizeTagText } from '../src/domain/tag-classifier.js';
import type { TagRuleSet } from '../src/domain/tag.js';
import { loadTagRuleSet } from '../src/infrastructure/tags/tag-rule-file.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteArticleSnapshotRepository,
  SqliteDocumentRepository,
  SqliteDocumentTextExtractionRepository,
  SqliteNoticeTagRepository,
} from '../src/infrastructure/sqlite/repositories.js';

const directories: string[] = [];

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-tags-'));
  directories.push(directory);
  return directory;
}

const rules: TagRuleSet = {
  version: 'test-v1',
  rules: [
    {
      slug: 'area-ti',
      label: 'TI',
      category: 'area',
      ruleVersion: 'test-v1',
      terms: ['tecnologia da informacao'],
      synonyms: ['analista de sistemas'],
      exclusions: ['sem tecnologia da informacao'],
      confidence: 0.9,
    },
    {
      slug: 'area-juridica',
      label: 'Jurídico',
      category: 'area',
      ruleVersion: 'test-v1',
      terms: ['advogado'],
      synonyms: ['direito'],
      exclusions: [],
      confidence: 0.9,
    },
    {
      slug: 'vinculo-concurso-publico',
      label: 'Concurso público',
      category: 'vinculo',
      ruleVersion: 'test-v1',
      terms: ['concurso publico'],
      synonyms: [],
      exclusions: ['processo seletivo simplificado'],
      confidence: 1,
    },
  ],
};

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('tag rules', () => {
  it('normalizes accents/case, preserves original evidence, and applies exclusions', () => {
    expect(normalizeTagText(' TECNOLOGIA DA INFORMAÇÃO ')).toBe('tecnologia da informacao');

    const tags = classifyNoticeTags(
      {
        noticeId: 'notice-001',
        articleTexts: ['CONCURSO PÚBLICO para Analista de Sistemas.'],
        pdfTexts: ['Edital para advogado.'],
      },
      rules,
    );

    expect(tags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: 'area-ti', source: 'article_rule' }),
        expect.objectContaining({ slug: 'area-juridica', source: 'pdf_rule' }),
        expect.objectContaining({ slug: 'vinculo-concurso-publico', source: 'article_rule' }),
      ]),
    );
    expect(tags.find((tag) => tag.slug === 'area-ti')?.evidence).toContain('Analista de Sistemas');

    expect(
      classifyNoticeTags(
        {
          noticeId: 'notice-002',
          articleTexts: ['Processo seletivo simplificado para concurso público.'],
          pdfTexts: [],
        },
        rules,
      ).map((tag) => tag.slug),
    ).not.toContain('vinculo-concurso-publico');
  });

  it('blocks a rule for the whole notice when an exclusion is present in another source', () => {
    const positiveOnPdf = classifyNoticeTags(
      {
        noticeId: 'notice-003',
        articleTexts: ['O aviso informa processo seletivo simplificado.'],
        pdfTexts: ['Este concurso público abre vagas.'],
      },
      rules,
    );
    expect(positiveOnPdf.map((tag) => tag.slug)).not.toContain('vinculo-concurso-publico');

    const positiveOnAnotherSnapshot = classifyNoticeTags(
      {
        noticeId: 'notice-004',
        articleTexts: [
          'Retificação: processo seletivo simplificado.',
          'O concurso público continua com inscrições abertas.',
        ],
        pdfTexts: [],
      },
      rules,
    );
    expect(positiveOnAnotherSnapshot.map((tag) => tag.slug)).not.toContain(
      'vinculo-concurso-publico',
    );
  });

  it('matches repeated whitespace while retaining the original evidence excerpt', () => {
    const tags = classifyNoticeTags(
      {
        noticeId: 'notice-005',
        articleTexts: ['Edital do CONCURSO   \n\tPÚBLICO para Analista de Sistemas.'],
        pdfTexts: [],
      },
      rules,
    );

    expect(tags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: 'vinculo-concurso-publico', source: 'article_rule' }),
        expect.objectContaining({ slug: 'area-ti', source: 'article_rule' }),
      ]),
    );
    expect(tags.find((tag) => tag.slug === 'vinculo-concurso-publico')?.evidence).toContain(
      'CONCURSO   \n\tPÚBLICO',
    );
  });

  it('loads only valid, versioned rule files', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'rules.json');
    writeFileSync(
      filePath,
      JSON.stringify({
        version: 'v9',
        rules: [
          {
            slug: 'area-ti',
            label: 'TI',
            category: 'area',
            terms: ['informatica'],
          },
        ],
      }),
    );
    await expect(loadTagRuleSet(filePath)).resolves.toEqual({
      version: 'v9',
      rules: [
        expect.objectContaining({ ruleVersion: 'v9', synonyms: [], exclusions: [], confidence: 1 }),
      ],
    });
    writeFileSync(filePath, JSON.stringify({ version: 'v9', rules: [] }));
    await expect(loadTagRuleSet(filePath)).rejects.toThrow('Regras de tags inválidas');
  });
});

describe('ClassifyNoticeTagsService', () => {
  it('persists article-first evidence, keeps manual tags, and replaces stale rule tags', () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      connection
        .prepare(
          "INSERT INTO sources (id, name, base_url, created_at) VALUES ('pci', 'PCI', 'https://example.test', '2026-08-12T00:00:00.000Z')",
        )
        .run();
      connection
        .prepare(
          `
          INSERT INTO notices (
            id, source_id, external_id, organization, title, registration_status,
            source_article_url, first_seen_at, last_seen_at, raw_json
          ) VALUES (
            'notice-001', 'pci', 'external-001', 'Órgão', 'Concurso', 'open',
            'https://example.test/noticia', '2026-08-12T00:00:00.000Z',
            '2026-08-12T00:00:00.000Z', '{}'
          )
        `,
        )
        .run();
      new SqliteArticleSnapshotRepository(connection).save({
        id: 'article-001',
        noticeId: 'notice-001',
        url: 'https://example.test/noticia',
        contentSha256: 'a'.repeat(64),
        htmlPath: 'raw/notice-001/a.html',
        plainText: 'Concurso Público para Analista de Sistemas.',
        publishedAt: null,
        fetchedAt: '2026-08-12T00:00:00.000Z',
        httpStatus: 200,
      });
      const documentId = new SqliteDocumentRepository(connection).save({
        noticeId: 'notice-001',
        kind: 'edital',
        label: 'Edital',
        originType: 'manual',
        originUrl: null,
        finalUrl: 'manual://local',
        originHost: '',
        status: 'downloaded',
        failureCode: null,
        failureDetail: null,
        contentSha256: 'b'.repeat(64),
        filePath: 'documents/notice-001/b.pdf',
        mimeType: 'application/pdf',
        byteSize: 100,
        discoveredAt: '2026-08-12T00:00:00.000Z',
        downloadedAt: '2026-08-12T00:00:00.000Z',
        lastAttemptAt: '2026-08-12T00:00:00.000Z',
      }).id;
      new SqliteDocumentTextExtractionRepository(connection).save({
        documentId,
        extractorVersion: 'pdfjs-dist/test',
        status: 'extracted',
        plainText: 'Edital para Advogado e Analista de Sistemas.',
        textSha256: 'c'.repeat(64),
        pageCount: 1,
        extractedAt: '2026-08-12T00:00:00.000Z',
      });
      connection
        .prepare(
          "INSERT INTO tags (id, slug, label, category, rule_version) VALUES ('manual-tag', 'manual', 'Manual', 'manual', 'manual-v1')",
        )
        .run();
      connection
        .prepare(
          "INSERT INTO notice_tags (notice_id, tag_id, source, confidence, evidence) VALUES ('notice-001', 'manual-tag', 'manual', 1, 'escolhido pelo usuário')",
        )
        .run();

      const tags = new SqliteNoticeTagRepository(connection);
      const service = new ClassifyNoticeTagsService(tags);
      expect(service.classify(rules)).toEqual({
        noticeCount: 1,
        articleTagCount: 2,
        pdfTagCount: 1,
        ruleVersion: 'test-v1',
      });
      expect(tags.listByNoticeId('notice-001')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ slug: 'area-ti', source: 'article_rule' }),
          expect.objectContaining({ slug: 'area-juridica', source: 'pdf_rule' }),
          expect.objectContaining({ slug: 'manual', source: 'manual' }),
        ]),
      );

      const updatedRules: TagRuleSet = {
        version: 'test-v2',
        rules: [{ ...rules.rules[1]!, ruleVersion: 'test-v2' }],
      };
      expect(service.classify(updatedRules)).toMatchObject({ articleTagCount: 0, pdfTagCount: 1 });
      expect(tags.listByNoticeId('notice-001')).toEqual([
        expect.objectContaining({ slug: 'area-juridica', source: 'pdf_rule' }),
        expect.objectContaining({ slug: 'manual', source: 'manual' }),
      ]);
    } finally {
      connection.close();
    }
  });
});
