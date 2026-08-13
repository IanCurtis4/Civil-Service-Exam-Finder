import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { getDocument, version } from 'pdfjs-dist/legacy/build/pdf.mjs';

import type { DocumentTextExtractionStatus } from '../../domain/document-text.js';

export const PDF_TEXT_EXTRACTOR_VERSION = `pdfjs-dist/${version}`;

export type ExtractedPdfText = {
  status: DocumentTextExtractionStatus;
  plainText: string | null;
  textSha256: string | null;
  pageCount: number;
};

export class PdfTextExtractor {
  async extract(filePath: string): Promise<ExtractedPdfText> {
    const data = new Uint8Array(await readFile(filePath));
    const loadingTask = getDocument({ data, isEvalSupported: false, useWorkerFetch: false });
    const document = await loadingTask.promise;
    try {
      const pages: string[] = [];
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (text !== '') pages.push(text);
      }

      const plainText = pages.join('\n\n').trim();
      if (plainText === '') {
        return {
          status: 'needs_ocr',
          plainText: null,
          textSha256: null,
          pageCount: document.numPages,
        };
      }
      return {
        status: 'extracted',
        plainText,
        textSha256: createHash('sha256').update(plainText).digest('hex'),
        pageCount: document.numPages,
      };
    } finally {
      await document.destroy();
    }
  }
}
