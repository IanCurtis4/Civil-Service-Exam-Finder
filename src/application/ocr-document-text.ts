import { isAbsolute, relative, resolve } from 'node:path';

import type { DocumentTextExtractionRepository } from '../domain/repositories.js';
import { PDF_TEXT_EXTRACTOR_VERSION } from '../infrastructure/documents/pdf-text-extractor.js';
import {
  TESSERACT_OCR_EXTRACTOR_VERSION,
  type OcrEngine,
  type OcrLimits,
} from '../infrastructure/documents/tesseract-ocr.js';

export type OcrDocumentTextOptions = OcrLimits & {
  documentIds?: readonly string[];
};

export type OcrDocumentTextResult = {
  eligibleCount: number;
  processedCount: number;
  extractedCount: number;
  needsOcrCount: number;
  skippedCount: number;
  failedCount: number;
  errors: string[];
  extractorVersion: string;
};

export class OcrDocumentTextService {
  private readonly dataDirectory: string;

  constructor(
    private readonly extractions: DocumentTextExtractionRepository,
    private readonly engine: OcrEngine,
    dataDirectory: string,
    private readonly now: () => Date = () => new Date(),
    private readonly textExtractorVersion = PDF_TEXT_EXTRACTOR_VERSION,
    private readonly ocrExtractorVersion = TESSERACT_OCR_EXTRACTOR_VERSION,
  ) {
    this.dataDirectory = resolve(dataDirectory);
  }

  async run(options: OcrDocumentTextOptions): Promise<OcrDocumentTextResult> {
    validateOptions(options);
    const requestedIds = options.documentIds === undefined ? null : new Set(options.documentIds);
    const candidates = this.extractions
      .listNeedsOcrDocuments(this.textExtractorVersion, this.ocrExtractorVersion)
      .filter((document) => requestedIds === null || requestedIds.has(document.id));
    const result: OcrDocumentTextResult = {
      eligibleCount: candidates.length,
      processedCount: 0,
      extractedCount: 0,
      needsOcrCount: 0,
      skippedCount: requestedIds === null ? 0 : requestedIds.size - candidates.length,
      failedCount: 0,
      errors: [],
      extractorVersion: this.ocrExtractorVersion,
    };
    for (const document of candidates) {
      try {
        const extracted = await this.engine.recognize(
          this.resolveDocumentPath(document.filePath),
          options,
        );
        this.extractions.save({
          documentId: document.id,
          extractorVersion: this.ocrExtractorVersion,
          status: extracted.plainText === null ? 'needs_ocr' : 'extracted',
          plainText: extracted.plainText,
          textSha256: extracted.textSha256,
          pageCount: extracted.pageCount,
          extractedAt: this.now().toISOString(),
        });
        result.processedCount += 1;
        if (extracted.plainText === null) result.needsOcrCount += 1;
        else result.extractedCount += 1;
      } catch (error) {
        result.failedCount += 1;
        result.errors.push(
          `Documento ${document.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return result;
  }

  private resolveDocumentPath(relativePath: string | null): string {
    if (relativePath === null || relativePath.trim() === '')
      throw new Error('Documento baixado sem caminho local.');
    const absolutePath = resolve(this.dataDirectory, relativePath);
    const relativePathFromData = relative(this.dataDirectory, absolutePath);
    if (
      relativePathFromData === '' ||
      relativePathFromData === '..' ||
      relativePathFromData.startsWith('..\\') ||
      relativePathFromData.startsWith('../') ||
      isAbsolute(relativePathFromData)
    ) {
      throw new Error('O caminho local do documento está fora do diretório de dados.');
    }
    return absolutePath;
  }
}

function validateOptions(options: OcrDocumentTextOptions): void {
  if (!Number.isInteger(options.maxPages) || options.maxPages < 1)
    throw new Error('O limite de páginas deve ser maior que zero.');
  if (!Number.isInteger(options.maxCpuTimeMs) || options.maxCpuTimeMs < 1_000)
    throw new Error('O orçamento de CPU deve ser de ao menos 1 segundo.');
  if (options.documentIds?.some((id) => id.trim() === ''))
    throw new Error('Identificador de documento inválido.');
}
