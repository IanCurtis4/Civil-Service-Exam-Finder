export { loadConfig } from './config.js';
export type { AppConfig, ConfigLoadOptions } from './config.js';
export { openDatabase } from './infrastructure/sqlite/database.js';
export { runMigrations } from './infrastructure/sqlite/migrations/index.js';
export {
  SqliteCatalogRepository,
  SqliteCatalogQueryRepository,
  SqliteArticleSnapshotRepository,
  SqliteAccessPolicyAuditRepository,
  SqliteDocumentRepository,
  SqliteSyncRunRepository,
} from './infrastructure/sqlite/repositories.js';
export { CapturePciArticleService } from './application/capture-pci-article.js';
export { ManualPdfImportService } from './application/import-manual-pdf.js';
export { DocumentResolver } from './application/resolve-documents.js';
export { RetryDocumentsService } from './application/retry-documents.js';
export { SyncPciService } from './application/sync-pci.js';
export { QueryCatalogService } from './application/query-catalog.js';
export {
  createExamFinderApplication,
  ExamFinderApplication,
  migrateApplication,
} from './application/exam-finder-application.js';
export type {
  ApplicationClassifyTagsInput,
  ApplicationArticleSnapshot,
  ApplicationDocument,
  ApplicationDownloadStatus,
  ApplicationInterestProfile,
  ApplicationInterestProfileInput,
  ApplicationListNoticesInput,
  ApplicationManualPdfImportInput,
  ApplicationNoticeDetails,
  ApplicationNoticeSummary,
  ApplicationPosition,
  ApplicationSyncInput,
  ApplicationTag,
  ApplicationOcrInput,
  ApplicationTargetPreview,
} from './application/exam-finder-application.js';
export { OcrDocumentTextService } from './application/ocr-document-text.js';
export type {
  OcrDocumentTextOptions,
  OcrDocumentTextResult,
} from './application/ocr-document-text.js';
export {
  OcrLimitError,
  TesseractOcrEngine,
  TESSERACT_OCR_EXTRACTOR_VERSION,
} from './infrastructure/documents/tesseract-ocr.js';
export type {
  OcrCommandRunner,
  OcrEngine,
  OcrLimits,
  OcrRecognition,
} from './infrastructure/documents/tesseract-ocr.js';
export { PciArticleHttpClient } from './infrastructure/http/polite-http-client.js';
export {
  ACCESS_POLICY_USER_AGENT,
  AccessPolicyError,
  AccessPolicyHttpClient,
} from './infrastructure/http/access-policy-client.js';
export type {
  AccessPolicyAuditSink,
  AccessPolicyErrorCode,
  AccessPolicyHttpClientOptions,
  AccessRequestOptions,
  AccessResponse,
} from './infrastructure/http/access-policy-client.js';
export { parsePciArticle } from './infrastructure/pci/article-parser.js';
export { RawArticleArchive } from './infrastructure/storage/raw-article-archive.js';
export { RawSyncPayloadArchive } from './infrastructure/storage/raw-sync-payload-archive.js';
export { SafePdfDownloader } from './infrastructure/documents/safe-pdf.js';
export { inspectOcrDependencies } from './infrastructure/documents/ocr-dependencies.js';
export type {
  OcrDependency,
  OcrDependencyProbe,
  OcrDependencyStatus,
} from './infrastructure/documents/ocr-dependencies.js';
export { startLocalWebServer } from './web-server.js';
export type { LocalWebServer } from './web-server.js';
export {
  createDesktopConfig,
  desktopUserDataDirectory,
  DESKTOP_PRODUCT_NAME,
} from './desktop/paths.js';
export {
  createDesktopWindowOptions,
  isDesktopExternalUrlAllowed,
  isDesktopNavigationAllowed,
  startDesktopRuntime,
} from './desktop/runtime.js';
export type {
  DesktopApp,
  DesktopRuntime,
  DesktopRuntimeDependencies,
  DesktopServer,
  DesktopWindow,
  DesktopWindowOptions,
} from './desktop/runtime.js';
export { verifyDesktopPackage } from './desktop/package-verification.js';
export type { DesktopPackageVerification } from './desktop/package-verification.js';
export { smokeDesktopArtifact } from './desktop/smoke.js';
export type { DesktopSmokeResult } from './desktop/smoke.js';
export {
  RELEASE_INTEGRITY_FILES,
  RELEASE_INTEGRITY_MANIFEST,
  renderReleaseIntegrityManifest,
  writeReleaseIntegrityManifest,
} from './release/integrity-manifest.js';
export type {
  NoticeUpsertInput,
  SourceInput,
  SyncRunFinishInput,
  SyncRunStartInput,
} from './domain/catalog.js';
export type {
  CatalogRepository,
  ArticleSnapshotRepository,
  DocumentSaveResult,
  DocumentRepository,
  StoredPosition,
  SyncRunRepository,
  AccessPolicyAuditRepository,
} from './domain/repositories.js';
export type {
  AccessPolicyAuditInput,
  AccessResourceType,
  StoredAccessPolicyAudit,
} from './domain/access-policy.js';
export type {
  CatalogListFilter,
  CatalogNoticeDetails,
  CatalogNoticeSummary,
  CatalogQueryRepository,
} from './domain/catalog-query.js';
export type { ArticleSnapshotInput, ParsedArticle } from './domain/article.js';
export type { DocumentInput, StoredDocument } from './domain/document.js';
export {
  calculateRegistrationStatus,
  calculateRegistrationStatusAt,
  DEFAULT_REGISTRATION_TIME_ZONE,
  getTodayInTimeZone,
} from './domain/registration-status.js';
export type { Clock, RegistrationStatusOptions } from './domain/registration-status.js';
export { ImportPciDiscoveryService } from './application/import-pci-discovery.js';
export { ImportDouDiscoveryService } from './application/import-dou-discovery.js';
export { ManageSeedsService } from './application/manage-seeds.js';
export { TargetPreviewService } from './application/target-preview.js';
export { PilotSourcesService } from './application/pilot-sources.js';
export { parseDouEdition, mapDouArticle } from './infrastructure/dou/discovery.js';
export { parseSeedDefinition } from './infrastructure/seeds/seed-schema.js';
export { SeedPreviewService, SeedPreviewError } from './infrastructure/seeds/seed-preview.js';
export type {
  SeedAutomationApproval,
  SeedDefinition,
  SeedPreview,
  SeedState,
  StoredSeed,
  StoredSeedVersion,
} from './domain/seed.js';
export { calculatePilotPreviewMetrics } from './domain/pilot-source.js';
export type {
  PilotCandidateReview,
  PilotPreviewMetrics,
  PilotPreviewResult,
  PilotReviewVerdict,
  PilotSourceId,
  PilotSourceStatus,
} from './domain/pilot-source.js';
export {
  FAPERJ_ANNUAL_CALLS_SEED,
  FAPERJ_ANNUAL_CALLS_URL,
} from './infrastructure/pilots/faperj.js';
export { FINEP_PILOT_STATUS } from './infrastructure/pilots/finep.js';
export { canonicalizeTargetUrl, createTargetPreview } from './domain/targeting.js';
export type {
  TargetCandidateInput,
  TargetClassification,
  TargetDocument,
  TargetEvidence,
  TargetPreview,
  TargetPreviewCandidate,
  TargetProposedAction,
} from './domain/targeting.js';
export type { OpportunityType, TargetDeadlineStatus } from './domain/interest-profile.js';
export type { SourceMetrics, SourceObservationInput } from './domain/source-observability.js';
export {
  mapPciNotice,
  parsePciListing,
  parsePciNotice,
  PciDiscoveryAdapter,
} from './infrastructure/pci/discovery.js';
export {
  McpClientError,
  McpProtocolError,
  McpRemoteError,
  McpTimeoutError,
  PciMcpClient,
} from './infrastructure/pci/mcp-client.js';
