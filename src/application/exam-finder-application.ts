import type { AppConfig } from '../config.js';
import type { CatalogNoticeDetails, CatalogNoticeSummary } from '../domain/catalog-query.js';
import type { RegistrationStatus } from '../domain/catalog.js';
import type { DocumentInput, DocumentOriginType } from '../domain/document.js';
import type { InterestProfile } from '../domain/interest-profile.js';
import type { TagSource } from '../domain/tag.js';
import type { DiscoveryImportResult } from '../domain/discovery.js';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { CapturePciArticleService } from './capture-pci-article.js';
import {
  ClassifyNoticeTagsService,
  type ClassifyNoticeTagsResult,
} from './classify-notice-tags.js';
import {
  ExtractDocumentTextService,
  type ExtractDocumentTextResult,
} from './extract-document-text.js';
import { ManualPdfImportService } from './import-manual-pdf.js';
import {
  OcrDocumentTextService,
  type OcrDocumentTextOptions,
  type OcrDocumentTextResult,
} from './ocr-document-text.js';
import { ImportPciDiscoveryService } from './import-pci-discovery.js';
import { ImportDouDiscoveryService } from './import-dou-discovery.js';
import { ManageSeedsService } from './manage-seeds.js';
import { TargetPreviewService } from './target-preview.js';
import {
  AuthorizedSeedSyncService,
  type AuthorizedSeedSyncOptions,
} from './sync-authorized-seeds.js';
import {
  ManageInterestProfilesService,
  type SaveInterestProfileOptions,
} from './manage-interest-profiles.js';
import { PruneRawCacheService, type PruneRawCacheResult } from './prune-raw-cache.js';
import { QueryCatalogService, type QueryCatalogListOptions } from './query-catalog.js';
import { DocumentResolver } from './resolve-documents.js';
import { RetryDocumentsService, type RetryDocumentsResult } from './retry-documents.js';
import { SyncPciService, type SyncPciResult } from './sync-pci.js';
import { PdfTextExtractor } from '../infrastructure/documents/pdf-text-extractor.js';
import { SafePdfDownloader } from '../infrastructure/documents/safe-pdf.js';
import { TesseractOcrEngine } from '../infrastructure/documents/tesseract-ocr.js';
import type { SourceMetrics } from '../domain/source-observability.js';
import type { SeedDefinition, SeedPreview, StoredSeed } from '../domain/seed.js';
import type { SeedAutomationApproval, StoredSeedVersion } from '../domain/seed.js';
import type {
  PilotCandidateReview,
  PilotPreviewResult,
  PilotSourceId,
  PilotSourceStatus,
} from '../domain/pilot-source.js';
import type { TargetPreview } from '../domain/targeting.js';
import type { SeedSyncResult } from '../domain/seed-sync.js';
import { PilotSourcesService } from './pilot-sources.js';
import { SeedPreviewService } from '../infrastructure/seeds/seed-preview.js';
import { PciArticleHttpClient } from '../infrastructure/http/polite-http-client.js';
import { PciDiscoveryAdapter } from '../infrastructure/pci/discovery.js';
import { PciMcpClient } from '../infrastructure/pci/mcp-client.js';
import { openDatabase, type SqliteConnection } from '../infrastructure/sqlite/database.js';
import { runMigrations } from '../infrastructure/sqlite/migrations/index.js';
import {
  SqliteArticleSnapshotRepository,
  SqliteAccessPolicyAuditRepository,
  SqliteCatalogQueryRepository,
  SqliteCatalogRepository,
  SqliteDocumentRepository,
  SqliteDocumentTextExtractionRepository,
  SqliteInterestProfileRepository,
  SqliteNoticeTagRepository,
  SqliteSyncRunRepository,
  SqliteSourceObservabilityRepository,
  SqliteSeedRepository,
  SqliteSeedSyncRepository,
} from '../infrastructure/sqlite/repositories.js';
import { RawArticleArchive } from '../infrastructure/storage/raw-article-archive.js';
import { RawSyncPayloadArchive } from '../infrastructure/storage/raw-sync-payload-archive.js';
import { loadTagRuleSet } from '../infrastructure/tags/tag-rule-file.js';

export type ApplicationListNoticesInput = QueryCatalogListOptions;
export type ApplicationNoticeSummary = {
  id: string;
  organization: string;
  title: string;
  uf: string | null;
  registrationStart: string | null;
  registrationStatus: RegistrationStatus;
  registrationEnd: string | null;
  sourceArticleUrl: string | null;
  lastSeenAt: string;
  downloadStatus: ApplicationDownloadStatus;
};

export type ApplicationDownloadStatus =
  | 'downloaded'
  | 'pending_manual'
  | 'failed'
  | 'rejected'
  | 'discovered'
  | 'not_downloaded';

export type ApplicationPosition = {
  id: string;
  name: string;
  normalizedName: string;
};

export type ApplicationDocument = {
  id: string;
  kind: DocumentInput['kind'];
  label: string;
  originType: DocumentOriginType;
  originUrl: string | null;
  finalUrl: string | null;
  originHost: string | null;
  status: DocumentInput['status'];
  failureCode: string | null;
  failureDetail: string | null;
  contentSha256: string | null;
  filePath: string | null;
  mimeType: string | null;
  byteSize: number | null;
  discoveredAt: string;
  downloadedAt: string | null;
  lastAttemptAt: string | null;
};

export type ApplicationTag = {
  slug: string;
  label: string;
  category: string;
  ruleVersion: string;
  source: TagSource;
  confidence: number;
  evidence: string | null;
};

export type ApplicationArticleSnapshot = {
  id: string;
  url: string | null;
  plainText: string;
  publishedAt: string | null;
  fetchedAt: string;
  httpStatus: number;
};

export type ApplicationNoticeDetails = ApplicationNoticeSummary & {
  source: { id: string; name: string; baseUrl: string | null };
  summary: string | null;
  educationLevel: string | null;
  vacanciesSalaryRaw: string | null;
  region: string | null;
  sourceOpenFlag: boolean | null;
  officialUrl: string | null;
  sourceUpdatedAt: string | null;
  firstSeenAt: string;
  positions: ApplicationPosition[];
  documents: ApplicationDocument[];
  tags: ApplicationTag[];
  articleSnapshots: ApplicationArticleSnapshot[];
};
export type ApplicationInterestProfileInput = SaveInterestProfileOptions;
export type ApplicationInterestProfile = InterestProfile;

export type ApplicationSyncInput = {
  source?: 'pci';
  metadataOnly?: boolean;
  profileName?: string;
  signal?: AbortSignal;
};

export type ApplicationManualPdfImportInput = {
  noticeId: string;
  filePath: string;
  label?: string;
  kind?: DocumentInput['kind'];
};

export type ApplicationClassifyTagsInput = {
  rulesPath: string;
};
export type ApplicationOcrInput = OcrDocumentTextOptions;
export type ApplicationTargetPreview = TargetPreview;
export type ApplicationAuthorizedSeedSyncOptions = AuthorizedSeedSyncOptions;

/**
 * Facade used by local user interfaces. Its public methods expose application
 * DTOs and use cases only; SQLite connections and repositories stay internal.
 */
export class ExamFinderApplication {
  private readonly connection: SqliteConnection;
  private readonly catalog: SqliteCatalogRepository;
  private readonly documents: SqliteDocumentRepository;
  private readonly articles: SqliteArticleSnapshotRepository;
  private readonly accessAudits: SqliteAccessPolicyAuditRepository;
  private readonly profiles: ManageInterestProfilesService;
  private readonly query: QueryCatalogService;

  constructor(private readonly config: Pick<AppConfig, 'dataDir' | 'databasePath'>) {
    this.connection = openDatabase(config.databasePath);
    runMigrations(this.connection);
    this.catalog = new SqliteCatalogRepository(this.connection);
    this.documents = new SqliteDocumentRepository(this.connection);
    this.articles = new SqliteArticleSnapshotRepository(this.connection);
    this.accessAudits = new SqliteAccessPolicyAuditRepository(this.connection);
    this.profiles = new ManageInterestProfilesService(
      new SqliteInterestProfileRepository(this.connection),
    );
    this.query = new QueryCatalogService(new SqliteCatalogQueryRepository(this.connection));
  }

  close(): void {
    this.connection.close();
  }

  listNotices(input: ApplicationListNoticesInput = {}): ApplicationNoticeSummary[] {
    return this.query
      .list(input)
      .map((notice) =>
        toApplicationNoticeSummary(notice, this.documents.listByNoticeId(notice.id)),
      );
  }

  getNotice(id: string): ApplicationNoticeDetails | undefined {
    const notice = this.query.show(id);
    return notice === undefined
      ? undefined
      : toApplicationNoticeDetails(notice, this.articles.listByNoticeId(id));
  }

  getDocumentFolder(noticeId: string): string | undefined {
    const document = this.documents.listByNoticeId(noticeId).find((item) => item.filePath !== null);
    if (document?.filePath === null || document === undefined) return undefined;
    const dataDirectory = resolve(this.config.dataDir);
    const absolutePath = resolve(dataDirectory, document.filePath);
    const insideDataDirectory = relative(dataDirectory, absolutePath);
    if (
      insideDataDirectory === '' ||
      insideDataDirectory === '..' ||
      insideDataDirectory.startsWith('..\\') ||
      isAbsolute(insideDataDirectory)
    ) {
      throw new Error('O arquivo local do documento está fora do diretório de dados.');
    }
    return dirname(absolutePath);
  }

  saveProfile(name: string, input: ApplicationInterestProfileInput): InterestProfile {
    return this.profiles.save(name, input);
  }

  listProfiles(): InterestProfile[] {
    return this.profiles.list();
  }

  getProfile(name: string): InterestProfile | undefined {
    return this.profiles.show(name);
  }

  deleteProfile(name: string): boolean {
    return this.profiles.delete(name);
  }

  async sync(input: ApplicationSyncInput = {}): Promise<SyncPciResult> {
    if (input.source !== undefined && input.source !== 'pci') {
      throw new Error('A única fonte disponível no MVP é pci.');
    }
    const profile =
      input.profileName === undefined ? undefined : this.profiles.show(input.profileName);
    if (input.profileName !== undefined && profile === undefined) {
      throw new Error(`Perfil não encontrado: ${input.profileName}`);
    }
    const downloader = new SafePdfDownloader({
      dataDirectory: this.config.dataDir,
      audit: this.accessAudits,
    });
    return new SyncPciService(
      this.catalog,
      new SqliteSyncRunRepository(this.connection),
      new PciDiscoveryAdapter(new PciMcpClient()),
      new ImportPciDiscoveryService(this.catalog),
      new RawSyncPayloadArchive(this.config.dataDir),
      new CapturePciArticleService(
        new PciArticleHttpClient({ audit: this.accessAudits }),
        new SqliteArticleSnapshotRepository(this.connection),
        new RawArticleArchive(this.config.dataDir),
      ),
      new DocumentResolver(this.documents, downloader),
      undefined,
      2,
      new SqliteSourceObservabilityRepository(this.connection),
    ).sync({
      metadataOnly: input.metadataOnly === true,
      ...(profile === undefined ? {} : { profile }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
  }

  async retryDocuments(signal?: AbortSignal): Promise<RetryDocumentsResult> {
    return new RetryDocumentsService(
      this.documents,
      new SafePdfDownloader({ dataDirectory: this.config.dataDir, audit: this.accessAudits }),
    ).retry(signal === undefined ? {} : { signal });
  }

  async importManualPdf(input: ApplicationManualPdfImportInput) {
    return new ManualPdfImportService(
      this.documents,
      new SafePdfDownloader({ dataDirectory: this.config.dataDir, audit: this.accessAudits }),
    ).import(input.noticeId, input.filePath, input.label, input.kind);
  }

  async extractDocumentText(): Promise<ExtractDocumentTextResult> {
    return new ExtractDocumentTextService(
      new SqliteDocumentTextExtractionRepository(this.connection),
      new PdfTextExtractor(),
      this.config.dataDir,
    ).extractAll();
  }

  async classifyTags(input: ApplicationClassifyTagsInput): Promise<ClassifyNoticeTagsResult> {
    const ruleSet = await loadTagRuleSet(input.rulesPath);
    return new ClassifyNoticeTagsService(new SqliteNoticeTagRepository(this.connection)).classify(
      ruleSet,
    );
  }

  async reprocessTags(rulesPath = 'config/tag-rules.v1.json'): Promise<ClassifyNoticeTagsResult> {
    return this.classifyTags({ rulesPath });
  }

  async ocrDocuments(input: ApplicationOcrInput): Promise<OcrDocumentTextResult> {
    return new OcrDocumentTextService(
      new SqliteDocumentTextExtractionRepository(this.connection),
      new TesseractOcrEngine(),
      this.config.dataDir,
    ).run(input);
  }

  importDouEdition(xml: string): DiscoveryImportResult {
    return new ImportDouDiscoveryService(
      this.catalog,
      new SqliteSourceObservabilityRepository(this.connection),
    ).import(xml);
  }

  sourceMetrics(now: Date = new Date()): SourceMetrics[] {
    return new SqliteSourceObservabilityRepository(this.connection).listMetrics(now);
  }

  validateSeed(value: unknown): SeedDefinition {
    return this.seedManager().validate(value);
  }

  addSeed(value: unknown, origin: string): StoredSeed {
    return this.seedManager().add(value, origin);
  }

  listSeeds(): StoredSeed[] {
    return this.seedManager().list();
  }

  seedHistory(id: string): StoredSeedVersion[] {
    return this.seedManager().history(id);
  }

  restoreSeedVersion(id: string, versionNumber: number): StoredSeed {
    return this.seedManager().restore(id, versionNumber);
  }

  previewSeedDefinition(value: unknown): Promise<SeedPreview> {
    return this.seedManager().previewDefinition(value);
  }

  approveSeedAutomaticDownload(
    seedId: string,
    profileName: string,
    confirmation: string,
  ): SeedAutomationApproval {
    if (confirmation !== 'HABILITAR') {
      throw new Error('Confirmação explícita inválida para downloads automáticos.');
    }
    const profile = this.profiles.show(profileName);
    if (profile === undefined) throw new Error(`Perfil não encontrado: ${profileName}`);
    return new SqliteSeedRepository(this.connection).approveAutomaticDownload(
      seedId,
      profile.id,
      new Date().toISOString(),
    );
  }

  pauseSeed(id: string): StoredSeed {
    return this.seedManager().pause(id);
  }

  testSeedDryRun(id: string): Promise<SeedPreview> {
    return this.seedManager().testDryRun(id);
  }

  listPilotSources(): PilotSourceStatus[] {
    return this.pilotSources().list();
  }

  previewPilotSource(
    sourceId: PilotSourceId,
    reviews: readonly PilotCandidateReview[] = [],
  ): Promise<PilotPreviewResult> {
    return this.pilotSources().preview(sourceId, reviews);
  }

  targetPreview(profileName: string, seedId: string): Promise<TargetPreview> {
    return new TargetPreviewService(
      new SqliteInterestProfileRepository(this.connection),
      new SqliteSeedRepository(this.connection),
      this.seedManager(),
    ).preview(profileName, seedId);
  }

  async syncAuthorizedSeeds(
    profileName: string,
    options: ApplicationAuthorizedSeedSyncOptions = {},
  ): Promise<SeedSyncResult> {
    const seeds = new SqliteSeedRepository(this.connection);
    return new AuthorizedSeedSyncService(
      new SqliteInterestProfileRepository(this.connection),
      seeds,
      seeds,
      this.catalog,
      this.documents,
      new SqliteSeedSyncRepository(this.connection),
      this.seedManager(),
      new SafePdfDownloader({ dataDirectory: this.config.dataDir, audit: this.accessAudits }),
    ).sync(profileName, options);
  }

  seedAutomationStatus(seedId: string, profileName: string): { authorized: boolean } {
    const profile = this.profiles.show(profileName);
    if (profile === undefined) throw new Error(`Perfil nÃ£o encontrado: ${profileName}`);
    return {
      authorized: new SqliteSeedRepository(this.connection).hasAutomaticDownloadApproval(
        seedId,
        profile.id,
      ),
    };
  }

  pruneRawCache(olderThanDays: number, apply = false): PruneRawCacheResult {
    return new PruneRawCacheService(this.config.dataDir).prune(olderThanDays, apply);
  }

  private seedManager(): ManageSeedsService {
    return new ManageSeedsService(
      new SqliteSeedRepository(this.connection),
      new SeedPreviewService({ audit: this.accessAudits }),
    );
  }

  private pilotSources(): PilotSourcesService {
    return new PilotSourcesService(new SeedPreviewService({ audit: this.accessAudits }));
  }
}

export function createExamFinderApplication(
  config: Pick<AppConfig, 'dataDir' | 'databasePath'>,
): ExamFinderApplication {
  return new ExamFinderApplication(config);
}

export function migrateApplication(config: Pick<AppConfig, 'databasePath'>): string[] {
  const connection = openDatabase(config.databasePath);
  try {
    return runMigrations(connection);
  } finally {
    connection.close();
  }
}

function toApplicationNoticeSummary(
  notice: CatalogNoticeSummary,
  documents: ReadonlyArray<DocumentInput> = [],
): ApplicationNoticeSummary {
  return {
    id: notice.id,
    organization: notice.organization,
    title: notice.title,
    uf: notice.uf,
    registrationStart: notice.registrationStart,
    registrationStatus: notice.registrationStatus,
    registrationEnd: notice.registrationEnd,
    sourceArticleUrl: safeHttpUrl(notice.sourceArticleUrl),
    lastSeenAt: notice.lastSeenAt,
    downloadStatus: summarizeDownloadStatus(documents),
  };
}

function toApplicationNoticeDetails(
  notice: CatalogNoticeDetails,
  snapshots: ReturnType<SqliteArticleSnapshotRepository['listByNoticeId']>,
): ApplicationNoticeDetails {
  return {
    ...toApplicationNoticeSummary(notice, notice.documents),
    source: { ...notice.source, baseUrl: safeHttpUrl(notice.source.baseUrl) },
    summary: notice.summary,
    educationLevel: notice.educationLevel,
    vacanciesSalaryRaw: notice.vacanciesSalaryRaw,
    region: notice.region,
    sourceOpenFlag: notice.sourceOpenFlag,
    officialUrl: safeHttpUrl(notice.officialUrl),
    sourceUpdatedAt: notice.sourceUpdatedAt,
    firstSeenAt: notice.firstSeenAt,
    positions: notice.positions.map((position) => ({ ...position })),
    documents: notice.documents.map((document) => ({
      id: document.id,
      kind: document.kind,
      label: document.label,
      originType: document.originType,
      originUrl: safeHttpUrl(document.originUrl),
      finalUrl: safeHttpUrl(document.finalUrl),
      originHost: document.originHost,
      status: document.status,
      failureCode: document.failureCode,
      failureDetail: document.failureDetail,
      contentSha256: document.contentSha256,
      filePath: document.filePath,
      mimeType: document.mimeType,
      byteSize: document.byteSize,
      discoveredAt: document.discoveredAt,
      downloadedAt: document.downloadedAt,
      lastAttemptAt: document.lastAttemptAt,
    })),
    tags: notice.tags.map((tag) => ({
      slug: tag.slug,
      label: tag.label,
      category: tag.category,
      ruleVersion: tag.ruleVersion,
      source: tag.source,
      confidence: tag.confidence,
      evidence: tag.evidence,
    })),
    articleSnapshots: snapshots.map((snapshot) => ({
      id: snapshot.id!,
      url: safeHttpUrl(snapshot.url),
      plainText: snapshot.plainText,
      publishedAt: snapshot.publishedAt,
      fetchedAt: snapshot.fetchedAt,
      httpStatus: snapshot.httpStatus,
    })),
  };
}

function summarizeDownloadStatus(
  documents: ReadonlyArray<DocumentInput>,
): ApplicationDownloadStatus {
  if (documents.some((document) => document.status === 'downloaded')) return 'downloaded';
  if (documents.some((document) => document.status === 'pending_manual')) return 'pending_manual';
  if (documents.some((document) => document.status === 'failed')) return 'failed';
  if (documents.some((document) => document.status === 'rejected')) return 'rejected';
  if (documents.some((document) => document.status === 'discovered')) return 'discovered';
  return 'not_downloaded';
}

function safeHttpUrl(value: string | null): string | null {
  if (value === null) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}
