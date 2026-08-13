import type { DiscoveryImportResult } from '../domain/discovery.js';
import type { CatalogRepository } from '../domain/repositories.js';
import type { RegistrationStatusOptions } from '../domain/registration-status.js';
import {
  mapPciNotice,
  parsePciListing,
  PCI_SOURCE_BASE_URL,
  PCI_SOURCE_ID,
  PCI_SOURCE_NAME,
} from '../infrastructure/pci/discovery.js';

export type ImportPciDiscoveryOptions = RegistrationStatusOptions & {
  sourceId?: string;
};

export class ImportPciDiscoveryService {
  private readonly now: () => Date;
  private readonly sourceId: string;
  private readonly timeZone: string | undefined;

  constructor(
    private readonly catalog: CatalogRepository,
    options: ImportPciDiscoveryOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.sourceId = options.sourceId ?? PCI_SOURCE_ID;
    this.timeZone = options.timeZone;
  }

  import(payload: unknown, batchNow: Date = this.now()): DiscoveryImportResult {
    const listing = parsePciListing(payload);
    const seenAt = batchNow.toISOString();
    this.catalog.upsertSource({
      id: this.sourceId,
      name: PCI_SOURCE_NAME,
      baseUrl: PCI_SOURCE_BASE_URL,
      createdAt: seenAt,
    });

    const result: DiscoveryImportResult = {
      discoveredCount: listing.data.length,
      savedCount: 0,
      newCount: 0,
      updatedCount: 0,
      failedCount: 0,
      noticeIds: [],
      failures: [],
    };

    for (const [itemIndex, item] of listing.data.entries()) {
      let externalId: string | null = null;
      try {
        const mapped = mapPciNotice(
          item,
          this.sourceId,
          seenAt,
          this.timeZone === undefined
            ? { now: () => batchNow }
            : { now: () => batchNow, timeZone: this.timeZone },
        );
        externalId = mapped.notice.externalId;
        const existing = this.catalog.findNoticeIdBySourceExternalId(
          this.sourceId,
          mapped.notice.externalId,
        );
        result.noticeIds.push(this.catalog.upsertNotice(mapped.notice));
        result.savedCount += 1;
        if (existing === undefined) result.newCount += 1;
        else result.updatedCount += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result.failedCount += 1;
        result.failures.push({
          itemIndex,
          externalId,
          code: externalId === null ? 'invalid_record' : 'persistence_error',
          message,
        });
      }
    }

    return result;
  }
}
