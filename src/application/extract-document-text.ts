import { isAbsolute, relative, resolve } from 'node:path';

import type { DocumentTextExtractionRepository } from '../domain/repositories.js';
import type { PdfTextExtractor } from '../infrastructure/documents/pdf-text-extractor.js';
import { PDF_TEXT_EXTRACTOR_VERSION } from '../infrastructure/documents/pdf-text-extractor.js';

export type ExtractDocumentTextResult = {
  eligibleCount: number;
  extractedCount: number;
  needsOcrCount: number;
  failedCount: number;
  errors: string[];
  extractorVersion: string;
};

export class ExtractDocumentTextService {
  private readonly dataDirectory: string;

  constructor(
    private readonly extractions: DocumentTextExtractionRepository,
    private readonly extractor: PdfTextExtractor,
    dataDirectory: string,
    private readonly now: () => Date = () => new Date(),
    private readonly extractorVersion = PDF_TEXT_EXTRACTOR_VERSION,
  ) {
    this.dataDirectory = resolve(dataDirectory);
  }

  async extractAll(): Promise<ExtractDocumentTextResult> {
    const documents = this.extractions.listUnprocessedDownloadedDocuments(this.extractorVersion);
    const result: ExtractDocumentTextResult = {
      eligibleCount: documents.length,
      extractedCount: 0,
      needsOcrCount: 0,
      failedCount: 0,
      errors: [],
      extractorVersion: this.extractorVersion,
    };

    for (const document of documents) {
      try {
        const filePath = this.resolveDocumentPath(document.filePath);
        const extracted = await this.extractor.extract(filePath);
        this.extractions.save({
          documentId: document.id,
          extractorVersion: this.extractorVersion,
          status: extracted.status,
          plainText: extracted.plainText,
          textSha256: extracted.textSha256,
          pageCount: extracted.pageCount,
          extractedAt: this.now().toISOString(),
        });
        if (extracted.status === 'extracted') result.extractedCount += 1;
        else result.needsOcrCount += 1;
      } catch (error) {
        result.failedCount += 1;
        const message = error instanceof Error ? error.message : String(error);
        result.errors.push(`Documento ${document.id}: ${message}`);
      }
    }
    return result;
  }

  private resolveDocumentPath(relativePath: string | null): string {
    if (relativePath === null || relativePath.trim() === '') {
      throw new Error('Documento baixado sem caminho local.');
    }
    const absolutePath = resolve(this.dataDirectory, relativePath);
    const pathFromDataDirectory = relative(this.dataDirectory, absolutePath);
    if (
      pathFromDataDirectory === '' ||
      pathFromDataDirectory.startsWith('..\\') ||
      pathFromDataDirectory.startsWith('../') ||
      pathFromDataDirectory === '..' ||
      isAbsolute(pathFromDataDirectory)
    ) {
      throw new Error('O caminho local do documento está fora do diretório de dados.');
    }
    return absolutePath;
  }
}
