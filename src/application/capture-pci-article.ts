import { randomUUID } from 'node:crypto';

import type { ParsedArticle } from '../domain/article.js';
import type { ArticleSnapshotRepository } from '../domain/repositories.js';
import type { FetchedHtml } from '../infrastructure/http/polite-http-client.js';
import { parsePciArticle } from '../infrastructure/pci/article-parser.js';
import type { RawArticleArchive } from '../infrastructure/storage/raw-article-archive.js';

export type ArticleFetcher = {
  fetchArticle(url: string): Promise<FetchedHtml>;
};

export type CapturePciArticleResult = {
  parsed: ParsedArticle;
  snapshotId: string;
  inserted: boolean;
};

export class CapturePciArticleService {
  constructor(
    private readonly fetcher: ArticleFetcher,
    private readonly snapshots: ArticleSnapshotRepository,
    private readonly archive: RawArticleArchive,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async capture(noticeId: string, articleUrl: string): Promise<CapturePciArticleResult> {
    const fetched = await this.fetcher.fetchArticle(articleUrl);
    const parsed = parsePciArticle(fetched.html, fetched.url);
    const archived = this.archive.archive(noticeId, fetched.html);
    const saved = this.snapshots.save({
      id: randomUUID(),
      noticeId,
      url: fetched.url,
      contentSha256: archived.contentSha256,
      htmlPath: archived.relativePath,
      plainText: parsed.plainText,
      publishedAt: parsed.publishedAt,
      fetchedAt: this.now().toISOString(),
      httpStatus: fetched.status,
    });

    return { parsed, snapshotId: saved.id, inserted: saved.inserted };
  }
}
