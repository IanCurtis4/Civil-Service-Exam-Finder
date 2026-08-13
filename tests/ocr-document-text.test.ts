import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { OcrDocumentTextService } from '../src/application/ocr-document-text.js';
import {
  OcrLimitError,
  TesseractOcrEngine,
  type OcrEngine,
} from '../src/infrastructure/documents/tesseract-ocr.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteDocumentRepository,
  SqliteDocumentTextExtractionRepository,
} from '../src/infrastructure/sqlite/repositories.js';

const directories: string[] = [];
function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-ocr-'));
  directories.push(directory);
  return directory;
}
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

describe('OcrDocumentTextService', () => {
  it('processes only local needs_ocr records under explicit page and CPU limits', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    const calls: Array<{ path: string; maxPages: number; maxCpuTimeMs: number }> = [];
    const engine: OcrEngine = {
      recognize: async (path, limits) => {
        calls.push({ path, ...limits });
        return {
          plainText: 'Edital digitalizado para Analista',
          textSha256: 'o'.repeat(64),
          pageCount: 2,
        };
      },
    };
    try {
      runMigrations(connection);
      connection
        .prepare(
          "INSERT INTO sources (id, name, base_url, created_at) VALUES ('pci', 'PCI', 'https://example.test', '2026-08-12T00:00:00.000Z')",
        )
        .run();
      connection
        .prepare(
          "INSERT INTO notices (id, source_id, external_id, organization, title, registration_status, source_article_url, first_seen_at, last_seen_at, raw_json) VALUES ('notice-001', 'pci', 'external-001', 'Órgão', 'Concurso', 'open', 'https://example.test/noticia', '2026-08-12T00:00:00.000Z', '2026-08-12T00:00:00.000Z', '{}')",
        )
        .run();
      const documents = new SqliteDocumentRepository(connection);
      const candidateId = documents.save(
        downloadedDocument('notice-001', 'documents/notice-001/scanned.pdf'),
      ).id;
      const textId = documents.save(
        downloadedDocument('notice-001', 'documents/notice-001/text.pdf', 'b'),
      ).id;
      const extractions = new SqliteDocumentTextExtractionRepository(connection);
      extractions.save(needsOcr(candidateId));
      extractions.save({
        ...needsOcr(textId),
        status: 'extracted',
        plainText: 'Texto nativo',
        textSha256: 't'.repeat(64),
      });
      const service = new OcrDocumentTextService(
        extractions,
        engine,
        directory,
        () => new Date('2026-08-12T12:00:00.000Z'),
        'text-v1',
        'ocr-v1',
      );

      await expect(service.run({ maxPages: 3, maxCpuTimeMs: 1_000 })).resolves.toMatchObject({
        eligibleCount: 1,
        processedCount: 1,
        extractedCount: 1,
        failedCount: 0,
        extractorVersion: 'ocr-v1',
      });
      expect(calls).toEqual([
        {
          path: join(directory, 'documents', 'notice-001', 'scanned.pdf'),
          maxPages: 3,
          maxCpuTimeMs: 1_000,
        },
      ]);
      expect(extractions.findByDocumentId(candidateId, 'ocr-v1')).toEqual(
        expect.objectContaining({
          status: 'extracted',
          plainText: 'Edital digitalizado para Analista',
          pageCount: 2,
        }),
      );
      await expect(service.run({ maxPages: 3, maxCpuTimeMs: 1_000 })).resolves.toMatchObject({
        eligibleCount: 0,
        processedCount: 0,
      });
    } finally {
      connection.close();
    }
  });

  it('does not invoke the engine when limits are invalid and reports OCR limits without downloading', async () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    let calls = 0;
    const engine: OcrEngine = {
      recognize: async () => {
        calls += 1;
        throw new OcrLimitError('page_limit', 'limite de páginas');
      },
    };
    try {
      runMigrations(connection);
      connection
        .prepare(
          "INSERT INTO sources (id, name, base_url, created_at) VALUES ('pci', 'PCI', 'https://example.test', '2026-08-12T00:00:00.000Z')",
        )
        .run();
      connection
        .prepare(
          "INSERT INTO notices (id, source_id, external_id, organization, title, registration_status, source_article_url, first_seen_at, last_seen_at, raw_json) VALUES ('notice-002', 'pci', 'external-002', 'Órgão', 'Concurso', 'open', 'https://example.test/noticia', '2026-08-12T00:00:00.000Z', '2026-08-12T00:00:00.000Z', '{}')",
        )
        .run();
      const documents = new SqliteDocumentRepository(connection);
      const documentId = documents.save(
        downloadedDocument('notice-002', 'documents/notice-002/scanned.pdf'),
      ).id;
      const extractions = new SqliteDocumentTextExtractionRepository(connection);
      extractions.save(needsOcr(documentId));
      const service = new OcrDocumentTextService(
        extractions,
        engine,
        directory,
        undefined,
        'text-v1',
        'ocr-v1',
      );
      await expect(service.run({ maxPages: 0, maxCpuTimeMs: 1_000 })).rejects.toThrow(
        'limite de páginas',
      );
      expect(calls).toBe(0);
      await expect(service.run({ maxPages: 1, maxCpuTimeMs: 500 })).rejects.toThrow(
        'ao menos 1 segundo',
      );
      await expect(service.run({ maxPages: 1, maxCpuTimeMs: 1_000 })).resolves.toMatchObject({
        eligibleCount: 1,
        processedCount: 0,
        failedCount: 1,
        errors: [expect.stringContaining('limite de páginas')],
      });
      expect(calls).toBe(1);
    } finally {
      connection.close();
    }
  });
});

describe('TesseractOcrEngine', () => {
  it('enforces the page cap before it can invoke the local command', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'two-pages.pdf');
    writeFileSync(filePath, createTwoPagePdf());

    await expect(
      new TesseractOcrEngine('command-that-must-not-run').recognize(filePath, {
        maxPages: 1,
        maxCpuTimeMs: 1_000,
      }),
    ).rejects.toMatchObject({ code: 'page_limit' });
  });

  it('rasterizes each PDF page to PNM before passing it to Tesseract', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'two-pages.pdf');
    writeFileSync(filePath, createTwoPagePdf());
    const calls: Array<{ command: string; arguments_: readonly string[] }> = [];
    const commandRunner = async (command: string, arguments_: readonly string[]) => {
      calls.push({ command, arguments_ });
      if (command === 'fake-pdftoppm') {
        const pagePosition = arguments_.indexOf('-f') + 1;
        const page = arguments_[pagePosition];
        const outputPrefix = arguments_.at(-1);
        if (page === undefined || outputPrefix === undefined)
          throw new Error('Rasterização inválida.');
        writeFileSync(`${outputPrefix}-${page}.ppm`, 'P3\n1 1\n255\n255 255 255\n');
        return '';
      }
      const imagePath = arguments_[0];
      if (imagePath === undefined) throw new Error('Imagem OCR ausente.');
      return `Texto ${imagePath.endsWith('page-1.ppm') ? 'um' : 'dois'}`;
    };
    const engine = new TesseractOcrEngine('fake-tesseract', 'por', 'fake-pdftoppm', commandRunner);

    await expect(engine.recognize(filePath, { maxPages: 2, maxCpuTimeMs: 5_000 })).resolves.toEqual(
      expect.objectContaining({ plainText: 'Texto um\n\nTexto dois', pageCount: 2 }),
    );
    expect(calls.map((call) => call.command)).toEqual([
      'fake-pdftoppm',
      'fake-tesseract',
      'fake-pdftoppm',
      'fake-tesseract',
    ]);
    const tesseractCalls = calls.filter((call) => call.command === 'fake-tesseract');
    expect(tesseractCalls.map((call) => call.arguments_[0])).toEqual([
      expect.stringMatching(/page-1\.ppm$/),
      expect.stringMatching(/page-2\.ppm$/),
    ]);
    expect(tesseractCalls.flatMap((call) => call.arguments_)).not.toContain(filePath);
    const rasterizerCall = calls.find((call) => call.command === 'fake-pdftoppm');
    expect(rasterizerCall?.arguments_).toContain('-scale-to');
    expect(rasterizerCall?.arguments_).toContain('2400');
    expect(rasterizerCall?.arguments_).not.toContain('-scale-to-x');
    expect(rasterizerCall?.arguments_).not.toContain('-scale-to-y');
  });

  it.each([
    ['retrato', 612, 792, { width: 1855, height: 2400 }],
    ['paisagem', 792, 612, { width: 2400, height: 1855 }],
  ])(
    'preserves the %s page proportion in the produced PNM image',
    async (_, width, height, expected) => {
      const directory = temporaryDirectory();
      const filePath = join(directory, 'page.pdf');
      writeFileSync(filePath, createSinglePagePdf(width, height));
      const producedDimensions: Array<{ width: number; height: number }> = [];
      const commandRunner = async (command: string, arguments_: readonly string[]) => {
        if (command === 'fake-pdftoppm') {
          const outputPrefix = arguments_.at(-1);
          if (outputPrefix === undefined) throw new Error('Rasterização inválida.');
          const scaleIndex = arguments_.indexOf('-scale-to');
          const scale = Number(arguments_[scaleIndex + 1]);
          if (!Number.isFinite(scale)) throw new Error('Escala ausente.');
          const ratio = width / height;
          const imageWidth = width >= height ? scale : Math.round(scale * ratio);
          const imageHeight = height >= width ? scale : Math.round(scale / ratio);
          writeFileSync(`${outputPrefix}-1.ppm`, createPnm(imageWidth, imageHeight));
          producedDimensions.push(readPnmDimensions(`${outputPrefix}-1.ppm`));
          return '';
        }
        return 'texto';
      };
      const engine = new TesseractOcrEngine(
        'fake-tesseract',
        'por',
        'fake-pdftoppm',
        commandRunner,
      );

      await expect(
        engine.recognize(filePath, { maxPages: 1, maxCpuTimeMs: 5_000 }),
      ).resolves.toMatchObject({
        plainText: 'texto',
      });
      expect(producedDimensions).toEqual([expected]);
      expect(Math.max(expected.width, expected.height)).toBe(2400);
      expect(expected.width / expected.height).toBeCloseTo(width / height, 3);
    },
  );

  it('shares one execution budget between rasterization and every OCR page', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'two-pages.pdf');
    writeFileSync(filePath, createTwoPagePdf());
    let currentTime = 0;
    const receivedBudgets: number[] = [];
    const commandRunner = async (
      command: string,
      arguments_: readonly string[],
      maxCpuTimeMs: number,
    ) => {
      receivedBudgets.push(maxCpuTimeMs);
      currentTime += 600;
      if (command === 'fake-pdftoppm') {
        const pagePosition = arguments_.indexOf('-f') + 1;
        const page = arguments_[pagePosition];
        const outputPrefix = arguments_.at(-1);
        if (page === undefined || outputPrefix === undefined)
          throw new Error('Rasterização inválida.');
        writeFileSync(`${outputPrefix}-${page}.ppm`, 'P3\n1 1\n255\n255 255 255\n');
      }
      return 'texto';
    };
    const engine = new TesseractOcrEngine(
      'fake-tesseract',
      'por',
      'fake-pdftoppm',
      commandRunner,
      () => currentTime,
    );

    await expect(
      engine.recognize(filePath, { maxPages: 2, maxCpuTimeMs: 1_000 }),
    ).rejects.toMatchObject({
      code: 'cpu_time_limit',
    });
    expect(receivedBudgets).toEqual([1_000, 400]);
  });
});

function downloadedDocument(noticeId: string, filePath: string, hash = 'a') {
  return {
    noticeId,
    kind: 'edital' as const,
    label: 'Edital',
    originType: 'manual' as const,
    originUrl: null,
    finalUrl: null,
    originHost: null,
    status: 'downloaded' as const,
    failureCode: null,
    failureDetail: null,
    contentSha256: hash.repeat(64),
    filePath,
    mimeType: 'application/pdf',
    byteSize: 10,
    discoveredAt: '2026-08-12T00:00:00.000Z',
    downloadedAt: '2026-08-12T00:00:00.000Z',
    lastAttemptAt: '2026-08-12T00:00:00.000Z',
  };
}

function needsOcr(documentId: string) {
  return {
    documentId,
    extractorVersion: 'text-v1',
    status: 'needs_ocr' as const,
    plainText: null,
    textSha256: null,
    pageCount: 2,
    extractedAt: '2026-08-12T00:00:00.000Z',
  };
}

function createTwoPagePdf(): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R >>',
    '<< /Length 0 >>\nstream\n\nendstream',
    '<< /Length 0 >>\nstream\n\nendstream',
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

function createSinglePagePdf(width: number, height: number): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R >>`,
    '<< /Length 0 >>\nstream\n\nendstream',
  ];
  return createPdf(objects);
}

function createPnm(width: number, height: number): string {
  return `P3\n# dimensão de teste\n${width} ${height}\n255\n255 255 255\n`;
}

function readPnmDimensions(filePath: string): { width: number; height: number } {
  const tokens = readFileSync(filePath, 'utf8')
    .replace(/#[^\n]*/g, '')
    .trim()
    .split(/\s+/);
  return { width: Number(tokens[1]), height: Number(tokens[2]) };
}

function createPdf(objects: string[]): Buffer {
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
