import type { DiscoveredNotice, DiscoveryImportResult } from '../domain/discovery.js';
import type { CatalogRepository, SourceObservabilityRepository } from '../domain/repositories.js';
import {
  DOU_SOURCE_BASE_URL,
  DOU_SOURCE_ID,
  DOU_SOURCE_NAME,
  mapDouArticle,
  parseDouEdition,
} from '../infrastructure/dou/discovery.js';

export class ImportDouDiscoveryService {
  constructor(
    private readonly catalog: CatalogRepository,
    private readonly observability: SourceObservabilityRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  import(xml: string): DiscoveryImportResult {
    const edition = parseDouEdition(xml);
    const seenAt = this.now().toISOString();
    this.catalog.upsertSource({
      id: DOU_SOURCE_ID,
      name: DOU_SOURCE_NAME,
      baseUrl: DOU_SOURCE_BASE_URL,
      createdAt: seenAt,
    });
    const result: DiscoveryImportResult = {
      discoveredCount: edition.articles.length,
      savedCount: 0,
      newCount: 0,
      updatedCount: 0,
      failedCount: 0,
      noticeIds: [],
      failures: [],
    };
    let parserFailureCount = 0;
    for (const [itemIndex, item] of edition.articles.entries()) {
      let externalId: string | null = null;
      let mapped: DiscoveredNotice;
      try {
        mapped = mapDouArticle(item, seenAt);
        externalId = mapped.notice.externalId;
      } catch (error) {
        result.failedCount += 1;
        parserFailureCount += 1;
        result.failures.push({
          itemIndex,
          externalId,
          code: 'invalid_record',
          message: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
      try {
        const existing = this.catalog.findNoticeIdBySourceExternalId(DOU_SOURCE_ID, externalId);
        result.noticeIds.push(this.catalog.upsertNotice(mapped.notice));
        result.savedCount += 1;
        if (existing === undefined) result.newCount += 1;
        else result.updatedCount += 1;
      } catch (error) {
        result.failedCount += 1;
        result.failures.push({
          itemIndex,
          externalId,
          code: 'persistence_error',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    this.observability.record({
      sourceId: DOU_SOURCE_ID,
      observedAt: seenAt,
      discoveredCount: result.discoveredCount,
      parsedCount: result.discoveredCount - parserFailureCount,
      parserFailureCount,
      savedCount: result.savedCount,
    });
    return result;
  }
}
