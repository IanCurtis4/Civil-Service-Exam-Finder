import type { StoredDocument } from '../domain/document.js';
import type { DocumentRepository } from '../domain/repositories.js';
import { PdfSafetyError, type SafePdfDownloader } from '../infrastructure/documents/safe-pdf.js';

export type RetryDocumentsOptions = {
  signal?: AbortSignal;
};

export type RetryDocumentsResult = {
  eligibleCount: number;
  downloadedCount: number;
  failedCount: number;
  cancelled: boolean;
};

export class RetryDocumentsService {
  constructor(
    private readonly documents: DocumentRepository,
    private readonly downloader: SafePdfDownloader,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async retry(options: RetryDocumentsOptions = {}): Promise<RetryDocumentsResult> {
    const retryable = this.documents.listRetryable();
    let downloadedCount = 0;
    let failedCount = 0;

    for (const document of retryable) {
      if (options.signal?.aborted === true) {
        return { eligibleCount: retryable.length, downloadedCount, failedCount, cancelled: true };
      }
      try {
        const saved = await this.downloader.download(document.noticeId, document.originUrl!);
        this.documents.updateRetryAttempt(this.successfulRetry(document, saved));
        downloadedCount += 1;
      } catch (error) {
        this.documents.updateRetryAttempt(this.failedRetry(document, error));
        failedCount += 1;
      }
    }

    return { eligibleCount: retryable.length, downloadedCount, failedCount, cancelled: false };
  }

  private successfulRetry(
    document: StoredDocument,
    saved: Awaited<ReturnType<SafePdfDownloader['download']>>,
  ): StoredDocument {
    const timestamp = this.now().toISOString();
    return {
      ...document,
      finalUrl: saved.finalUrl,
      originHost: saved.originHost,
      status: 'downloaded',
      failureCode: null,
      failureDetail: null,
      contentSha256: saved.contentSha256,
      filePath: saved.relativePath,
      mimeType: saved.mimeType,
      byteSize: saved.byteSize,
      downloadedAt: timestamp,
      lastAttemptAt: timestamp,
    };
  }

  private failedRetry(document: StoredDocument, error: unknown): StoredDocument {
    const safety = error instanceof PdfSafetyError ? error : null;
    return {
      ...document,
      finalUrl: null,
      originHost: (() => {
        try {
          return new URL(document.originUrl!).hostname;
        } catch {
          return null;
        }
      })(),
      status:
        safety?.code === 'private_host' ||
        safety?.code === 'disallowed_url' ||
        safety?.code === 'pci_protected_host'
          ? 'rejected'
          : 'failed',
      failureCode: safety?.code ?? 'retry_error',
      failureDetail: error instanceof Error ? error.message : String(error),
      contentSha256: null,
      filePath: null,
      mimeType: null,
      byteSize: null,
      downloadedAt: null,
      lastAttemptAt: this.now().toISOString(),
    };
  }
}
