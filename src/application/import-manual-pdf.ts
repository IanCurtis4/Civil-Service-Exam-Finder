import { basename } from 'node:path';

import type { DocumentInput } from '../domain/document.js';
import type { DocumentRepository } from '../domain/repositories.js';
import { PdfSafetyError } from '../infrastructure/documents/safe-pdf.js';
import type { SafePdfDownloader } from '../infrastructure/documents/safe-pdf.js';

export class ManualPdfImportService {
  constructor(
    private readonly documents: DocumentRepository,
    private readonly downloader: SafePdfDownloader,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async import(
    noticeId: string,
    filePath: string,
    label = basename(filePath),
    kind: DocumentInput['kind'] = 'edital',
  ) {
    const timestamp = this.now().toISOString();
    try {
      const saved = await this.downloader.importLocal(noticeId, filePath);
      return this.documents.save({
        noticeId,
        kind,
        label,
        originType: 'manual',
        originUrl: null,
        finalUrl: null,
        originHost: null,
        status: 'downloaded',
        failureCode: null,
        failureDetail: null,
        contentSha256: saved.contentSha256,
        filePath: saved.relativePath,
        mimeType: saved.mimeType,
        byteSize: saved.byteSize,
        discoveredAt: timestamp,
        downloadedAt: timestamp,
        lastAttemptAt: timestamp,
      });
    } catch (error) {
      const safety = error instanceof PdfSafetyError ? error : null;
      return this.documents.save({
        noticeId,
        kind,
        label,
        originType: 'manual',
        originUrl: null,
        finalUrl: null,
        originHost: null,
        status: 'failed',
        failureCode: safety?.code ?? 'manual_import_error',
        failureDetail: error instanceof Error ? error.message : String(error),
        contentSha256: null,
        filePath: null,
        mimeType: null,
        byteSize: null,
        discoveredAt: timestamp,
        downloadedAt: null,
        lastAttemptAt: timestamp,
      });
    }
  }
}
