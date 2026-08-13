import type { ParsedArticle } from '../domain/article.js';
import type { DocumentInput } from '../domain/document.js';
import type { DocumentRepository } from '../domain/repositories.js';
import { PdfSafetyError } from '../infrastructure/documents/safe-pdf.js';
import type { SafePdfDownloader } from '../infrastructure/documents/safe-pdf.js';
import { isPciHost } from '../infrastructure/documents/safe-pdf.js';

const documentKeyword = /\b(edital|retifica(?:ção|cao)|anexo)\b/i;

export function classifyDocument(label: string, url: string): DocumentInput['kind'] {
  const value = `${label} ${url}`.toLowerCase();
  if (value.includes('retifica')) return 'retificacao';
  if (value.includes('anexo')) return 'anexo';
  if (value.includes('edital')) return 'edital';
  return 'unknown';
}

export function findOfficialDocumentLinks(
  html: string,
  pageUrl: string,
): Array<{ url: string; label: string }> {
  const links = [
    ...html.matchAll(/<a\b[^>]*href=["'](?<href>[^"']+)["'][^>]*>(?<text>[\s\S]*?)<\/a>/gi),
  ];
  const result = new Map<string, { url: string; label: string }>();
  for (const match of links) {
    const href = match.groups?.href;
    const label = (match.groups?.text ?? '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (href === undefined || !documentKeyword.test(`${label} ${href}`)) continue;
    try {
      const url = new URL(href, pageUrl);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        result.set(url.href, { url: url.href, label });
      }
    } catch {
      // Links inválidos não são candidatos.
    }
  }
  return [...result.values()];
}

export type OfficialPageFetcher = { fetch(url: string): Promise<string> };

export type DocumentResolutionResult = {
  downloadedCount: number;
  pendingManualCount: number;
  failedCount: number;
  errors: string[];
};

export class DocumentResolver {
  private readonly officialPages: OfficialPageFetcher;

  constructor(
    private readonly documents: DocumentRepository,
    private readonly downloader: SafePdfDownloader,
    officialPages?: OfficialPageFetcher,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.officialPages = officialPages ?? {
      fetch: (url) => this.downloader.fetchOfficialPage(url),
    };
  }

  async resolve(noticeId: string, article: ParsedArticle): Promise<DocumentResolutionResult> {
    const timestamp = this.now().toISOString();
    const result: DocumentResolutionResult = {
      downloadedCount: 0,
      pendingManualCount: 0,
      failedCount: 0,
      errors: [],
    };
    for (const label of article.pciProtectedDocumentLabels ?? []) {
      const saved = this.documents.save(this.pendingManual(noticeId, label, timestamp));
      if (saved.inserted || saved.transitioned) result.pendingManualCount += 1;
    }

    for (const candidate of article.documentCandidates) {
      if (isPciHost(new URL(candidate.url).hostname)) {
        const saved = this.documents.save(this.pendingManual(noticeId, candidate.label, timestamp));
        if (saved.inserted || saved.transitioned) result.pendingManualCount += 1;
      } else {
        this.addResult(
          result,
          await this.downloadCandidate(noticeId, candidate.url, candidate.label, timestamp),
        );
      }
    }

    if (article.officialUrl !== null) {
      try {
        const html = await this.officialPages.fetch(article.officialUrl);
        for (const candidate of findOfficialDocumentLinks(html, article.officialUrl)) {
          this.addResult(
            result,
            await this.downloadCandidate(noticeId, candidate.url, candidate.label, timestamp),
          );
        }
      } catch (error) {
        const failed = this.failed(
          noticeId,
          article.officialUrl,
          'Página oficial',
          timestamp,
          error,
        );
        this.documents.save(failed);
        result.failedCount += 1;
        result.errors.push(failed.failureDetail ?? 'Falha ao consultar a página oficial.');
      }
    }
    return result;
  }

  private async downloadCandidate(
    noticeId: string,
    url: string,
    label: string,
    timestamp: string,
  ): Promise<DocumentResolutionResult> {
    try {
      const saved = await this.downloader.download(noticeId, url);
      const stored = this.documents.save({
        noticeId,
        kind: classifyDocument(label, url),
        label,
        originType: 'remote',
        originUrl: url,
        finalUrl: saved.finalUrl,
        originHost: saved.originHost,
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
      return {
        downloadedCount: stored.inserted || stored.transitioned ? 1 : 0,
        pendingManualCount: 0,
        failedCount: 0,
        errors: [],
      };
    } catch (error) {
      const failed = this.failed(noticeId, url, label, timestamp, error);
      this.documents.save(failed);
      return {
        downloadedCount: 0,
        pendingManualCount: 0,
        failedCount: 1,
        errors: [failed.failureDetail ?? `Falha ao baixar ${url}.`],
      };
    }
  }

  private addResult(target: DocumentResolutionResult, source: DocumentResolutionResult): void {
    target.downloadedCount += source.downloadedCount;
    target.pendingManualCount += source.pendingManualCount;
    target.failedCount += source.failedCount;
    target.errors.push(...source.errors);
  }

  private pendingManual(noticeId: string, label: string, timestamp: string): DocumentInput {
    return {
      noticeId,
      kind: classifyDocument(label, ''),
      label,
      originType: 'remote',
      originUrl: null,
      finalUrl: null,
      originHost: 'www.pciconcursos.com.br',
      status: 'pending_manual',
      failureCode: 'pci_protected_document',
      failureDetail: 'O PCI exige verificação JavaScript para liberar este documento.',
      contentSha256: null,
      filePath: null,
      mimeType: null,
      byteSize: null,
      discoveredAt: timestamp,
      downloadedAt: null,
      lastAttemptAt: timestamp,
    };
  }

  private failed(
    noticeId: string,
    url: string,
    label: string,
    timestamp: string,
    error: unknown,
  ): DocumentInput {
    const safety = error instanceof PdfSafetyError ? error : null;
    return {
      noticeId,
      kind: classifyDocument(label, url),
      label,
      originType: 'remote',
      originUrl: url,
      finalUrl: null,
      originHost: (() => {
        try {
          return new URL(url).hostname;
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
      failureCode: safety?.code ?? 'official_page_error',
      failureDetail: error instanceof Error ? error.message : String(error),
      contentSha256: null,
      filePath: null,
      mimeType: null,
      byteSize: null,
      discoveredAt: timestamp,
      downloadedAt: null,
      lastAttemptAt: timestamp,
    };
  }
}
