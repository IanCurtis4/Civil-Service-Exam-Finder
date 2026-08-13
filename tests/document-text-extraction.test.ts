import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ExtractDocumentTextService } from '../src/application/extract-document-text.js';
import type { DocumentInput } from '../src/domain/document.js';
import { PdfTextExtractor } from '../src/infrastructure/documents/pdf-text-extractor.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteDocumentRepository,
  SqliteDocumentTextExtractionRepository,
} from '../src/infrastructure/sqlite/repositories.js';

const directories: string[] = [];

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-text-'));
  directories.push(directory);
  return directory;
}

function createPdf(text: string | null): Buffer {
  const content = text === null ? '' : `BT\n/F1 16 Tf\n72 720 Td\n(${text}) Tj\nET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(content, 'utf8')} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function downloadedDocument(
  noticeId: string,
  relativePath: string,
  overrides: Partial<DocumentInput> = {},
): DocumentInput {
  return {
    noticeId,
    kind: 'edital',
    label: 'Edital',
    originType: 'manual',
    originUrl: null,
    finalUrl: 'manual://local',
    originHost: '',
    status: 'downloaded',
    failureCode: null,
    failureDetail: null,
    contentSha256: 'a'.repeat(64),
    filePath: relativePath,
    mimeType: 'application/pdf',
    byteSize: 100,
    discoveredAt: '2026-08-12T00:00:00.000Z',
    downloadedAt: '2026-08-12T00:00:00.000Z',
    lastAttemptAt: '2026-08-12T00:00:00.000Z',
    ...overrides,
  };
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('PdfTextExtractor', () => {
  it('extracts and hashes a PDF text layer', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'textual.pdf');
    writeFileSync(filePath, createPdf('Analista de Sistemas'));

    const result = await new PdfTextExtractor().extract(filePath);

    expect(result).toEqual({
      status: 'extracted',
      plainText: 'Analista de Sistemas',
      textSha256: createHash('sha256').update('Analista de Sistemas').digest('hex'),
      pageCount: 1,
    });
  });

  it('marks a PDF with no text layer as needs_ocr', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'digitalizado.pdf');
    writeFileSync(filePath, createPdf(null));

    await expect(new PdfTextExtractor().extract(filePath)).resolves.toEqual({
      status: 'needs_ocr',
      plainText: null,
      textSha256: null,
      pageCount: 1,
    });
  });
});

describe('ExtractDocumentTextService', () => {
  it('persists extractor version and text hash, then skips the same version', async () => {
    const directory = temporaryDirectory();
    const dataDirectory = join(directory, 'data');
    const relativePath = 'documents/notice-001/textual.pdf';
    const filePath = join(dataDirectory, ...relativePath.split('/'));
    const scannedRelativePath = 'documents/notice-001/digitalizado.pdf';
    const scannedFilePath = join(dataDirectory, ...scannedRelativePath.split('/'));
    mkdirSync(join(dataDirectory, 'documents', 'notice-001'), { recursive: true });
    writeFileSync(filePath, createPdf('Texto persistido'));
    writeFileSync(scannedFilePath, createPdf(null));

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
      const documents = new SqliteDocumentRepository(connection);
      const documentId = documents.save(downloadedDocument('notice-001', relativePath)).id;
      const scannedDocumentId = documents.save(
        downloadedDocument('notice-001', scannedRelativePath, {
          label: 'Edital digitalizado',
          contentSha256: 'b'.repeat(64),
        }),
      ).id;
      const extractions = new SqliteDocumentTextExtractionRepository(connection);
      const service = new ExtractDocumentTextService(
        extractions,
        new PdfTextExtractor(),
        dataDirectory,
        () => new Date('2026-08-12T12:00:00.000Z'),
        'pdfjs-dist/test-version',
      );

      await expect(service.extractAll()).resolves.toMatchObject({
        eligibleCount: 2,
        extractedCount: 1,
        needsOcrCount: 1,
        failedCount: 0,
        extractorVersion: 'pdfjs-dist/test-version',
      });
      expect(extractions.findByDocumentId(documentId, 'pdfjs-dist/test-version')).toEqual({
        documentId,
        extractorVersion: 'pdfjs-dist/test-version',
        status: 'extracted',
        plainText: 'Texto persistido',
        textSha256: createHash('sha256').update('Texto persistido').digest('hex'),
        pageCount: 1,
        extractedAt: '2026-08-12T12:00:00.000Z',
      });
      expect(extractions.findByDocumentId(scannedDocumentId, 'pdfjs-dist/test-version')).toEqual({
        documentId: scannedDocumentId,
        extractorVersion: 'pdfjs-dist/test-version',
        status: 'needs_ocr',
        plainText: null,
        textSha256: null,
        pageCount: 1,
        extractedAt: '2026-08-12T12:00:00.000Z',
      });
      await expect(service.extractAll()).resolves.toMatchObject({
        eligibleCount: 0,
        extractedCount: 0,
      });
    } finally {
      connection.close();
    }
  });

  it('isolates an unreadable PDF without persisting an extraction', async () => {
    const directory = temporaryDirectory();
    const dataDirectory = join(directory, 'data');
    const relativePath = 'documents/notice-001/corrompido.pdf';
    const filePath = join(dataDirectory, ...relativePath.split('/'));
    mkdirSync(join(dataDirectory, 'documents', 'notice-001'), { recursive: true });
    writeFileSync(filePath, 'não é um PDF');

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
      const documents = new SqliteDocumentRepository(connection);
      const documentId = documents.save(downloadedDocument('notice-001', relativePath)).id;
      const extractions = new SqliteDocumentTextExtractionRepository(connection);
      const service = new ExtractDocumentTextService(
        extractions,
        new PdfTextExtractor(),
        dataDirectory,
        undefined,
        'pdfjs-dist/test-version',
      );

      await expect(service.extractAll()).resolves.toMatchObject({
        eligibleCount: 1,
        extractedCount: 0,
        needsOcrCount: 0,
        failedCount: 1,
        errors: [expect.stringContaining(documentId)],
      });
      expect(extractions.findByDocumentId(documentId, 'pdfjs-dist/test-version')).toBeUndefined();
    } finally {
      connection.close();
    }
  });
});
