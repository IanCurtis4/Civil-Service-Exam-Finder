import { randomUUID } from 'node:crypto';

import type {
  NoticeUpsertInput,
  SourceInput,
  SyncRunFinishInput,
  SyncRunStartInput,
} from '../../domain/catalog.js';
import type { ArticleSnapshotInput } from '../../domain/article.js';
import type {
  CatalogListFilter,
  CatalogNoticeDetails,
  CatalogNoticeSummary,
  CatalogQueryRepository,
} from '../../domain/catalog-query.js';
import type { DocumentInput, StoredDocument } from '../../domain/document.js';
import type {
  DocumentTextExtractionInput,
  StoredDocumentTextExtraction,
} from '../../domain/document-text.js';
import type {
  ArticleSnapshotRepository,
  CatalogRepository,
  DocumentRepository,
  DocumentSaveResult,
  DocumentTextExtractionRepository,
  StoredPosition,
  SyncRunRepository,
  NoticeTagRepository,
  InterestProfileRepository,
  SourceObservabilityRepository,
  SeedRepository,
  AccessPolicyAuditRepository,
  SeedAutomationApprovalRepository,
  SeedSyncRepository,
} from '../../domain/repositories.js';
import type { NoticeTagAssignment, StoredNoticeTag, TaggingInput } from '../../domain/tag.js';
import type {
  InterestProfile,
  InterestProfileCriteria,
  InterestProfileInput,
} from '../../domain/interest-profile.js';
import type { SqliteConnection } from './database.js';
import type { SourceMetrics, SourceObservationInput } from '../../domain/source-observability.js';
import type {
  SeedAutomationApproval,
  SeedDefinition,
  SeedState,
  StoredSeed,
  StoredSeedVersion,
} from '../../domain/seed.js';
import type { AccessPolicyAuditInput } from '../../domain/access-policy.js';
import type {
  SeedSyncCandidateUpsertInput,
  SeedSyncCandidateReconciliation,
  SeedSyncExecutionOutcome,
  SeedSyncRunCandidateInput,
  SeedSyncRunFinishInput,
  SeedSyncRunStartInput,
  SeedSyncSeedResultInput,
  StoredSeedSyncCandidate,
} from '../../domain/seed-sync.js';
import { parseSeedDefinition } from '../seeds/seed-schema.js';

type NoticeRow = {
  id: string;
};

type PositionRow = {
  id: string;
  name: string;
  normalized_name: string;
};

type CatalogNoticeSummaryRow = {
  id: string;
  organization: string;
  title: string;
  uf: string | null;
  registration_start: string | null;
  registration_status: CatalogNoticeSummary['registrationStatus'];
  registration_end: string | null;
  source_article_url: string;
  last_seen_at: string;
};

type CatalogNoticeDetailsRow = CatalogNoticeSummaryRow & {
  source_id: string;
  source_name: string;
  source_base_url: string;
  summary: string | null;
  education_level: string | null;
  vacancies_salary_raw: string | null;
  region: string | null;
  source_open_flag: number | null;
  official_url: string | null;
  source_updated_at: string | null;
  first_seen_at: string;
};

type ArticleSnapshotRow = {
  id: string;
  notice_id: string;
  url: string;
  content_sha256: string;
  html_path: string;
  plain_text: string;
  published_at: string | null;
  fetched_at: string;
  http_status: number;
};

function normalizePositionName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Mark}/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export class SqliteCatalogRepository implements CatalogRepository {
  private readonly findNoticeId;
  private readonly upsertSourceStatement;
  private readonly insertNoticeStatement;
  private readonly updateNoticeStatement;
  private readonly upsertPositionStatement;
  private readonly listPositionsStatement;

  constructor(private readonly connection: SqliteConnection) {
    this.findNoticeId = connection.prepare(
      'SELECT id FROM notices WHERE source_id = ? AND external_id = ?',
    );
    this.upsertSourceStatement = connection.prepare(`
      INSERT INTO sources (id, name, base_url, created_at)
      VALUES (@id, @name, @baseUrl, @createdAt)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        base_url = excluded.base_url
    `);
    this.insertNoticeStatement = connection.prepare(`
      INSERT INTO notices (
        id, source_id, external_id, organization, title, summary, education_level,
        vacancies_salary_raw, region, uf, registration_start, registration_end,
        source_open_flag, registration_status, source_article_url, official_url,
        source_updated_at, first_seen_at, last_seen_at, raw_json
      ) VALUES (
        @id, @sourceId, @externalId, @organization, @title, @summary, @educationLevel,
        @vacanciesSalaryRaw, @region, @uf, @registrationStart, @registrationEnd,
        @sourceOpenFlag, @registrationStatus, @sourceArticleUrl, @officialUrl,
        @sourceUpdatedAt, @firstSeenAt, @lastSeenAt, @rawJson
      )
    `);
    this.updateNoticeStatement = connection.prepare(`
      UPDATE notices SET
        organization = @organization,
        title = @title,
        summary = @summary,
        education_level = @educationLevel,
        vacancies_salary_raw = @vacanciesSalaryRaw,
        region = @region,
        uf = @uf,
        registration_start = @registrationStart,
        registration_end = @registrationEnd,
        source_open_flag = @sourceOpenFlag,
        registration_status = @registrationStatus,
        source_article_url = @sourceArticleUrl,
        official_url = @officialUrl,
        source_updated_at = @sourceUpdatedAt,
        last_seen_at = @lastSeenAt,
        raw_json = @rawJson
      WHERE id = @id
    `);
    this.upsertPositionStatement = connection.prepare(`
      INSERT INTO positions (id, notice_id, name, normalized_name)
      VALUES (@id, @noticeId, @name, @normalizedName)
      ON CONFLICT(notice_id, normalized_name) DO UPDATE SET name = excluded.name
    `);
    this.listPositionsStatement = connection.prepare(`
      SELECT id, name, normalized_name
      FROM positions
      WHERE notice_id = ?
      ORDER BY normalized_name
    `);
  }

  upsertSource(source: SourceInput): void {
    this.upsertSourceStatement.run(source);
  }

  upsertNotice(input: NoticeUpsertInput): string {
    return this.connection.transaction(() => {
      const existing = this.findNoticeId.get(input.sourceId, input.externalId) as
        | NoticeRow
        | undefined;
      const id = existing?.id ?? input.id ?? randomUUID();
      const statementInput = {
        ...input,
        id,
        sourceOpenFlag: input.sourceOpenFlag === null ? null : Number(input.sourceOpenFlag),
      };

      if (existing === undefined) {
        this.insertNoticeStatement.run(statementInput);
      } else {
        this.updateNoticeStatement.run(statementInput);
      }

      const positionsByNormalizedName = new Map<string, string>();
      for (const position of input.positions) {
        positionsByNormalizedName.set(normalizePositionName(position.name), position.name);
      }

      for (const [normalizedName, name] of positionsByNormalizedName) {
        this.upsertPositionStatement.run({
          id: randomUUID(),
          noticeId: id,
          name,
          normalizedName,
        });
      }

      this.deletePositionsNotReceived(id, [...positionsByNormalizedName.keys()]);

      return id;
    })();
  }

  private deletePositionsNotReceived(noticeId: string, normalizedNames: readonly string[]): void {
    if (normalizedNames.length === 0) {
      this.connection.prepare('DELETE FROM positions WHERE notice_id = ?').run(noticeId);
      return;
    }

    const placeholders = normalizedNames.map(() => '?').join(', ');
    this.connection
      .prepare(
        `DELETE FROM positions
         WHERE notice_id = ? AND normalized_name NOT IN (${placeholders})`,
      )
      .run(noticeId, ...normalizedNames);
  }

  findNoticeIdBySourceExternalId(sourceId: string, externalId: string): string | undefined {
    const row = this.findNoticeId.get(sourceId, externalId) as NoticeRow | undefined;
    return row?.id;
  }

  listPositions(noticeId: string): StoredPosition[] {
    return (this.listPositionsStatement.all(noticeId) as PositionRow[]).map((row) => ({
      id: row.id,
      name: row.name,
      normalizedName: row.normalized_name,
    }));
  }
}

export class SqliteCatalogQueryRepository implements CatalogQueryRepository {
  private readonly findStatement;
  private readonly listPositionsStatement;
  private readonly documents: SqliteDocumentRepository;
  private readonly tags: SqliteNoticeTagRepository;

  constructor(private readonly connection: SqliteConnection) {
    this.findStatement = connection.prepare(`
      SELECT n.id, n.organization, n.title, n.uf, n.registration_start, n.registration_status,
        n.registration_end, n.source_article_url, n.last_seen_at, n.source_id, s.name AS source_name,
        s.base_url AS source_base_url, n.summary, n.education_level, n.vacancies_salary_raw,
        n.region, n.source_open_flag, n.official_url, n.source_updated_at,
        n.first_seen_at
      FROM notices n
      JOIN sources s ON s.id = n.source_id
      WHERE n.id = ?
    `);
    this.listPositionsStatement = connection.prepare(`
      SELECT id, name, normalized_name
      FROM positions WHERE notice_id = ? ORDER BY normalized_name, id
    `);
    this.documents = new SqliteDocumentRepository(connection);
    this.tags = new SqliteNoticeTagRepository(connection);
  }

  listNotices(filter: CatalogListFilter): CatalogNoticeSummary[] {
    const tagPlaceholders = filter.tagSlugs.map(() => '?').join(', ');
    const tagClause =
      filter.tagSlugs.length === 0
        ? ''
        : `
          AND n.id IN (
            SELECT nt.notice_id
            FROM notice_tags nt
            JOIN tags t ON t.id = nt.tag_id
            WHERE t.slug IN (${tagPlaceholders})
            GROUP BY nt.notice_id
            HAVING COUNT(DISTINCT t.slug) = ?
          )`;
    const relevanceExpression =
      filter.search === null ? '0' : 'bm25(notice_search, 5.0, 4.0, 3.0, 1.0)';
    const searchClause = filter.search === null ? '' : 'AND notice_search MATCH @search';
    const statement = this.connection.prepare(`
      SELECT n.id, n.organization, n.title, n.uf, n.registration_start, n.registration_status,
        n.registration_end, n.source_article_url, n.last_seen_at,
        ${relevanceExpression} AS relevance
      FROM notices n
      JOIN notice_search ON notice_search.notice_id = n.id
      WHERE 1 = 1
        ${searchClause}
        AND (@uf IS NULL OR n.uf = @uf)
        AND (@educationLevel IS NULL OR lower(n.education_level) = lower(@educationLevel))
        AND (@deadlineAfter IS NULL OR n.registration_end >= @deadlineAfter)
        AND (@deadlineBefore IS NULL OR n.registration_end <= @deadlineBefore)
        AND (
          @hasPdf = 0 OR EXISTS (
            SELECT 1 FROM documents d
            WHERE d.notice_id = n.id AND d.status = 'downloaded' AND d.mime_type = 'application/pdf'
          )
        )
        ${tagClause}
      ORDER BY
        CASE WHEN @sort = 'relevance' THEN relevance END,
        n.registration_end IS NULL,
        n.registration_end,
        n.organization COLLATE NOCASE,
        n.title COLLATE NOCASE,
        n.id
    `);
    const parameters: unknown[] = [
      {
        ...(filter.search === null ? {} : { search: filter.search }),
        uf: filter.uf,
        educationLevel: filter.educationLevel,
        deadlineAfter: filter.deadlineAfter,
        deadlineBefore: filter.deadlineBefore,
        hasPdf: Number(filter.hasPdf),
        sort: filter.sort,
      },
    ];
    if (filter.tagSlugs.length > 0) {
      parameters.push(...filter.tagSlugs, filter.tagSlugs.length);
    }
    return (statement.all(...parameters) as CatalogNoticeSummaryRow[]).map((row) =>
      this.toSummary(row),
    );
  }

  findNoticeById(id: string): CatalogNoticeDetails | undefined {
    const row = this.findStatement.get(id) as CatalogNoticeDetailsRow | undefined;
    if (row === undefined) return undefined;
    return {
      ...this.toSummary(row),
      source: { id: row.source_id, name: row.source_name, baseUrl: row.source_base_url },
      summary: row.summary,
      educationLevel: row.education_level,
      vacanciesSalaryRaw: row.vacancies_salary_raw,
      region: row.region,
      registrationStart: row.registration_start,
      sourceOpenFlag: row.source_open_flag === null ? null : row.source_open_flag === 1,
      officialUrl: row.official_url,
      sourceUpdatedAt: row.source_updated_at,
      firstSeenAt: row.first_seen_at,
      positions: (this.listPositionsStatement.all(id) as PositionRow[]).map((position) => ({
        id: position.id,
        name: position.name,
        normalizedName: position.normalized_name,
      })),
      documents: this.documents.listByNoticeId(id),
      tags: this.tags.listByNoticeId(id),
    };
  }

  private toSummary(row: CatalogNoticeSummaryRow): CatalogNoticeSummary {
    return {
      id: row.id,
      organization: row.organization,
      title: row.title,
      uf: row.uf,
      registrationStart: row.registration_start,
      registrationStatus: row.registration_status,
      registrationEnd: row.registration_end,
      sourceArticleUrl: row.source_article_url,
      lastSeenAt: row.last_seen_at,
    };
  }
}

export class SqliteSyncRunRepository implements SyncRunRepository {
  private readonly insertStatement;
  private readonly setRawPayloadPathStatement;
  private readonly finishStatement;

  constructor(connection: SqliteConnection) {
    this.insertStatement = connection.prepare(`
      INSERT INTO sync_runs (id, source_id, started_at, status, raw_payload_path)
      VALUES (@id, @sourceId, @startedAt, 'running', @rawPayloadPath)
    `);
    this.finishStatement = connection.prepare(`
      UPDATE sync_runs SET
        status = @status,
        finished_at = @finishedAt,
        discovered_count = @discoveredCount,
        saved_count = @savedCount,
        downloaded_count = @downloadedCount,
        failed_count = @failedCount,
        error_summary = @errorSummary
      WHERE id = @id
    `);
    this.setRawPayloadPathStatement = connection.prepare(`
      UPDATE sync_runs SET raw_payload_path = ? WHERE id = ?
    `);
  }

  start(input: SyncRunStartInput): string {
    const id = input.id ?? randomUUID();
    this.insertStatement.run({ ...input, id });
    return id;
  }

  setRawPayloadPath(id: string, rawPayloadPath: string): void {
    const result = this.setRawPayloadPathStatement.run(rawPayloadPath, id);
    if (result.changes !== 1) {
      throw new Error(`Execução de sincronização não encontrada: ${id}`);
    }
  }

  finish(input: SyncRunFinishInput): void {
    const result = this.finishStatement.run(input);
    if (result.changes !== 1) {
      throw new Error(`Execução de sincronização não encontrada: ${input.id}`);
    }
  }
}

type SourceMetricsRow = {
  source_id: string;
  source_name: string;
  runs_count: number;
  discovered_count: number;
  parsed_count: number;
  parser_failure_count: number;
  saved_count: number;
  last_observed_at: string | null;
  last_seen_at: string | null;
};

export class SqliteSourceObservabilityRepository implements SourceObservabilityRepository {
  private readonly insertStatement;
  private readonly listMetricsStatement;

  constructor(private readonly connection: SqliteConnection) {
    this.insertStatement = connection.prepare(`
      INSERT INTO source_observations (
        id, source_id, observed_at, discovered_count, parsed_count, parser_failure_count, saved_count
      ) VALUES (
        @id, @sourceId, @observedAt, @discoveredCount, @parsedCount, @parserFailureCount, @savedCount
      )
    `);
    this.listMetricsStatement = connection.prepare(`
      SELECT s.id AS source_id, s.name AS source_name,
        COALESCE(o.runs_count, 0) AS runs_count,
        COALESCE(o.discovered_count, 0) AS discovered_count,
        COALESCE(o.parsed_count, 0) AS parsed_count,
        COALESCE(o.parser_failure_count, 0) AS parser_failure_count,
        COALESCE(o.saved_count, 0) AS saved_count,
        o.last_observed_at,
        n.last_seen_at
      FROM sources s
      LEFT JOIN (
        SELECT source_id, COUNT(*) AS runs_count, SUM(discovered_count) AS discovered_count,
          SUM(parsed_count) AS parsed_count, SUM(parser_failure_count) AS parser_failure_count,
          SUM(saved_count) AS saved_count, MAX(observed_at) AS last_observed_at
        FROM source_observations GROUP BY source_id
      ) o ON o.source_id = s.id
      LEFT JOIN (
        SELECT source_id, MAX(last_seen_at) AS last_seen_at FROM notices GROUP BY source_id
      ) n ON n.source_id = s.id
      ORDER BY s.name COLLATE NOCASE, s.id
    `);
  }

  record(input: SourceObservationInput): void {
    this.insertStatement.run({ id: randomUUID(), ...input });
  }

  listMetrics(now: Date): SourceMetrics[] {
    return (this.listMetricsStatement.all() as SourceMetricsRow[]).map((row) => {
      const parserCoverage = ratio(row.parsed_count, row.discovered_count);
      return {
        sourceId: row.source_id,
        sourceName: row.source_name,
        runsCount: row.runs_count,
        discoveredCount: row.discovered_count,
        parsedCount: row.parsed_count,
        parserFailureCount: row.parser_failure_count,
        savedCount: row.saved_count,
        parserCoverage,
        parserFailureRate: ratio(row.parser_failure_count, row.discovered_count),
        catalogCoverage: ratio(row.saved_count, row.discovered_count),
        lastObservedAt: row.last_observed_at,
        dataAgeSeconds:
          row.last_seen_at === null
            ? null
            : Math.max(0, (now.getTime() - Date.parse(row.last_seen_at)) / 1_000),
      };
    });
  }
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

type SeedRow = {
  id: string;
  definition_json: string;
  origin: string;
  state: SeedState;
  last_validated_at: string | null;
  validation_error: string | null;
  created_at: string;
  updated_at: string;
};

type SeedVersionRow = {
  seed_id: string;
  version_number: number;
  definition_json: string;
  origin: string;
  created_at: string;
};

export class SqliteSeedRepository implements SeedRepository, SeedAutomationApprovalRepository {
  private readonly saveStatement;
  private readonly findStatement;
  private readonly listStatement;
  private readonly stateStatement;
  private readonly listVersionsStatement;
  private readonly findVersionStatement;
  private readonly maxVersionStatement;
  private readonly insertVersionStatement;
  private readonly restoreStatement;
  private readonly approveAutomaticDownloadStatement;
  private readonly hasAutomaticDownloadApprovalStatement;
  private readonly revokeAutomaticDownloadApprovalsStatement;

  constructor(private readonly connection: SqliteConnection) {
    this.saveStatement = connection.prepare(`
      INSERT INTO seed_registry (
        id, definition_json, version, origin, state, last_validated_at, validation_error, created_at, updated_at
      ) VALUES (
        @id, @definitionJson, @version, @origin, @state, @validatedAt, @validationError, @createdAt, @updatedAt
      ) ON CONFLICT(id) DO UPDATE SET
        definition_json = excluded.definition_json, version = excluded.version, origin = excluded.origin,
        state = excluded.state, last_validated_at = excluded.last_validated_at,
        validation_error = excluded.validation_error, updated_at = excluded.updated_at
    `);
    this.findStatement = connection.prepare(`
      SELECT id, definition_json, origin, state, last_validated_at, validation_error, created_at, updated_at
      FROM seed_registry WHERE id = ?
    `);
    this.listStatement = connection.prepare(`
      SELECT id, definition_json, origin, state, last_validated_at, validation_error, created_at, updated_at
      FROM seed_registry ORDER BY updated_at DESC, id
    `);
    this.stateStatement = connection.prepare(`
      UPDATE seed_registry SET state = ?, updated_at = ? WHERE id = ?
    `);
    this.listVersionsStatement = connection.prepare(`
      SELECT seed_id, version_number, definition_json, origin, created_at
      FROM seed_versions WHERE seed_id = ? ORDER BY version_number DESC
    `);
    this.findVersionStatement = connection.prepare(`
      SELECT seed_id, version_number, definition_json, origin, created_at
      FROM seed_versions WHERE seed_id = ? AND version_number = ?
    `);
    this.maxVersionStatement = connection.prepare(
      'SELECT MAX(version_number) AS version_number FROM seed_versions WHERE seed_id = ?',
    );
    this.insertVersionStatement = connection.prepare(`
      INSERT INTO seed_versions (seed_id, version_number, definition_json, origin, created_at)
      VALUES (@seedId, @versionNumber, @definitionJson, @origin, @createdAt)
    `);
    this.restoreStatement = connection.prepare(`
      UPDATE seed_registry SET
        definition_json = @definitionJson, version = @version, origin = @origin,
        last_validated_at = @updatedAt, validation_error = NULL, updated_at = @updatedAt
      WHERE id = @id
    `);
    this.approveAutomaticDownloadStatement = connection.prepare(`
      INSERT INTO seed_profile_automation_approvals (seed_id, profile_id, approved_at)
      VALUES (@seedId, @profileId, @approvedAt)
      ON CONFLICT(seed_id, profile_id) DO UPDATE SET approved_at = excluded.approved_at
    `);
    this.hasAutomaticDownloadApprovalStatement = connection.prepare(`
      SELECT 1 FROM seed_profile_automation_approvals WHERE seed_id = ? AND profile_id = ?
    `);
    this.revokeAutomaticDownloadApprovalsStatement = connection.prepare(
      'DELETE FROM seed_profile_automation_approvals WHERE seed_id = ?',
    );
  }

  save(
    definition: SeedDefinition,
    origin: string,
    state: SeedState,
    validatedAt: string,
    validationError: string | null,
  ): StoredSeed {
    const existing = this.findById(definition.id);
    const now = validatedAt;
    const definitionJson = JSON.stringify(definition);
    this.connection.transaction(() => {
      this.saveStatement.run({
        id: definition.id,
        definitionJson,
        version: definition.version,
        origin,
        state,
        validatedAt,
        validationError,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      });
      const createdNewVersion =
        existing === undefined ||
        JSON.stringify(existing.definition) !== definitionJson ||
        existing.origin !== origin;
      if (createdNewVersion) {
        this.insertVersion(definition.id, definitionJson, origin, now);
        // Approval is for the reviewed configuration, never just its stable ID.
        this.revokeAutomaticDownloadApprovalsStatement.run(definition.id);
      }
    })();
    return this.findById(definition.id)!;
  }

  findById(id: string): StoredSeed | undefined {
    const row = this.findStatement.get(id) as SeedRow | undefined;
    return row === undefined ? undefined : toStoredSeed(row);
  }

  list(): StoredSeed[] {
    return (this.listStatement.all() as SeedRow[]).map(toStoredSeed);
  }

  listVersions(id: string): StoredSeedVersion[] {
    return (this.listVersionsStatement.all(id) as SeedVersionRow[]).map(toStoredSeedVersion);
  }

  restoreVersion(id: string, versionNumber: number, updatedAt: string): StoredSeed {
    if (!Number.isInteger(versionNumber) || versionNumber < 1) {
      throw new Error('Versão de semente inválida.');
    }
    const current = this.findById(id);
    if (current === undefined) throw new Error(`Semente não encontrada: ${id}`);
    const target = this.findVersionStatement.get(id, versionNumber) as SeedVersionRow | undefined;
    if (target === undefined)
      throw new Error(`Versão ${versionNumber} não encontrada para a semente.`);
    const targetDefinition = parseSeedDefinition(JSON.parse(target.definition_json));
    const targetJson = JSON.stringify(targetDefinition);
    if (targetJson === JSON.stringify(current.definition) && target.origin === current.origin) {
      return current;
    }
    this.connection.transaction(() => {
      this.restoreStatement.run({
        id,
        definitionJson: targetJson,
        version: targetDefinition.version,
        origin: target.origin,
        updatedAt,
      });
      this.insertVersion(id, targetJson, target.origin, updatedAt);
      // A rollback is a configuration change too; require renewed consent.
      this.revokeAutomaticDownloadApprovalsStatement.run(id);
    })();
    return this.findById(id)!;
  }

  setState(id: string, state: SeedState, updatedAt: string): StoredSeed {
    if (this.stateStatement.run(state, updatedAt, id).changes !== 1)
      throw new Error(`Semente não encontrada: ${id}`);
    return this.findById(id)!;
  }

  approveAutomaticDownload(
    seedId: string,
    profileId: string,
    approvedAt: string,
  ): SeedAutomationApproval {
    if (this.findById(seedId) === undefined) throw new Error(`Semente não encontrada: ${seedId}`);
    this.approveAutomaticDownloadStatement.run({ seedId, profileId, approvedAt });
    return { seedId, profileId, approvedAt };
  }

  hasAutomaticDownloadApproval(seedId: string, profileId: string): boolean {
    return this.hasAutomaticDownloadApprovalStatement.get(seedId, profileId) !== undefined;
  }

  private insertVersion(
    seedId: string,
    definitionJson: string,
    origin: string,
    createdAt: string,
  ): void {
    const row = this.maxVersionStatement.get(seedId) as { version_number: number | null };
    this.insertVersionStatement.run({
      seedId,
      versionNumber: (row.version_number ?? 0) + 1,
      definitionJson,
      origin,
      createdAt,
    });
  }
}

function toStoredSeed(row: SeedRow): StoredSeed {
  return {
    definition: parseSeedDefinition(JSON.parse(row.definition_json)),
    origin: row.origin,
    state: row.state,
    lastValidatedAt: row.last_validated_at,
    validationError: row.validation_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toStoredSeedVersion(row: SeedVersionRow): StoredSeedVersion {
  return {
    seedId: row.seed_id,
    versionNumber: row.version_number,
    definition: parseSeedDefinition(JSON.parse(row.definition_json)),
    origin: row.origin,
    createdAt: row.created_at,
  };
}

type SeedSyncCandidateRow = {
  id: string;
  notice_id: string;
  canonical_url: string;
  content_sha256: string | null;
  title: string;
  url: string;
  deadline_date: string | null;
  classification: StoredSeedSyncCandidate['classification'];
  proposed_action: StoredSeedSyncCandidate['proposedAction'];
  evidence_json: string;
  reasons_json: string;
  last_execution_outcome: SeedSyncExecutionOutcome;
  created_at: string;
  updated_at: string;
};

type SeedSyncCandidateSourceRow = { seed_id: string; seed_name: string };

/** SQLite persistence for the auditable T24 seed execution pipeline. */
export class SqliteSeedSyncRepository implements SeedSyncRepository {
  private readonly startStatement;
  private readonly finishStatement;
  private readonly findByIdStatement;
  private readonly findByUrlStatement;
  private readonly findByHashStatement;
  private readonly upsertCandidateStatement;
  private readonly upsertUrlAliasStatement;
  private readonly upsertSourceStatement;
  private readonly listSourcesStatement;
  private readonly mergeSourcesStatement;
  private readonly upsertDocumentSourceStatement;
  private readonly mergeDocumentSourcesStatement;
  private readonly mergeUrlAliasesStatement;
  private readonly updateContentHashStatement;
  private readonly listDocumentsForNoticeStatement;
  private readonly findDocumentByHashStatement;
  private readonly findDownloadedDocumentByOriginStatement;
  private readonly deleteIncompleteDocumentsByOriginStatement;
  private readonly moveDocumentStatement;
  private readonly deleteDocumentStatement;
  private readonly hasDownloadedDocumentStatement;
  private readonly deleteDuplicateRunCandidatesStatement;
  private readonly moveRunCandidatesStatement;
  private readonly deleteCandidateStatement;
  private readonly deleteNoticeStatement;
  private readonly recordSeedResultStatement;
  private readonly recordRunCandidateStatement;
  private readonly updateCandidateOutcomeStatement;

  constructor(private readonly connection: SqliteConnection) {
    this.startStatement = connection.prepare(`
      INSERT INTO seed_sync_runs (
        id, profile_id, profile_name, selected_seed_ids_json, started_at, status,
        selected_seed_count, active_seed_count
      ) VALUES (
        @id, @profileId, @profileName, @selectedSeedIdsJson, @startedAt, 'running',
        @selectedSeedCount, 0
      )
    `);
    this.finishStatement = connection.prepare(`
      UPDATE seed_sync_runs SET
        finished_at = @finishedAt, status = @status,
        selected_seed_count = @selectedSeedCount, active_seed_count = @activeSeedCount,
        discovered_count = @discoveredCount, candidate_count = @candidateCount,
        matched_count = @matchedCount, uncertain_count = @uncertainCount,
        rejected_count = @rejectedCount, authorized_count = @authorizedCount,
        downloaded_count = @downloadedCount, already_downloaded_count = @alreadyDownloadedCount,
        pending_authorization_count = @pendingAuthorizationCount,
        manual_review_count = @manualReviewCount, blocked_count = @blockedCount,
        failed_count = @failedCount, error_summary = @errorSummary
      WHERE id = @id
    `);
    this.findByIdStatement = connection.prepare(`
      SELECT id, notice_id, canonical_url, content_sha256, title, url, deadline_date,
        classification, proposed_action, evidence_json, reasons_json,
        last_execution_outcome, created_at, updated_at
      FROM seed_sync_candidates WHERE id = ?
    `);
    this.findByUrlStatement = connection.prepare(`
      SELECT candidate.id, candidate.notice_id, candidate.canonical_url, candidate.content_sha256,
        candidate.title, candidate.url, candidate.deadline_date, candidate.classification,
        candidate.proposed_action, candidate.evidence_json, candidate.reasons_json,
        candidate.last_execution_outcome, candidate.created_at, candidate.updated_at
      FROM seed_sync_candidate_url_aliases AS alias
      JOIN seed_sync_candidates AS candidate ON candidate.id = alias.candidate_id
      WHERE alias.canonical_url = ?
    `);
    this.findByHashStatement = connection.prepare(`
      SELECT id, notice_id, canonical_url, content_sha256, title, url, deadline_date,
        classification, proposed_action, evidence_json, reasons_json,
        last_execution_outcome, created_at, updated_at
      FROM seed_sync_candidates WHERE content_sha256 = ?
    `);
    this.upsertCandidateStatement = connection.prepare(`
      INSERT INTO seed_sync_candidates (
        id, notice_id, canonical_url, content_sha256, title, url, deadline_date,
        classification, proposed_action, evidence_json, reasons_json,
        last_execution_outcome, created_at, updated_at
      ) VALUES (
        @id, @noticeId, @canonicalUrl, @contentSha256, @title, @url, @date,
        @classification, @proposedAction, @evidenceJson, @reasonsJson,
        'not_downloaded', @recordedAt, @recordedAt
      ) ON CONFLICT(id) DO UPDATE SET
        content_sha256 = COALESCE(excluded.content_sha256, seed_sync_candidates.content_sha256),
        title = excluded.title, url = excluded.url, deadline_date = excluded.deadline_date,
        classification = excluded.classification, proposed_action = excluded.proposed_action,
        evidence_json = excluded.evidence_json, reasons_json = excluded.reasons_json,
        updated_at = excluded.updated_at
    `);
    this.upsertUrlAliasStatement = connection.prepare(`
      INSERT INTO seed_sync_candidate_url_aliases (
        candidate_id, canonical_url, first_seen_at, last_seen_at
      ) VALUES (@candidateId, @canonicalUrl, @recordedAt, @recordedAt)
      ON CONFLICT(canonical_url) DO UPDATE SET
        candidate_id = excluded.candidate_id,
        last_seen_at = excluded.last_seen_at
    `);
    this.upsertSourceStatement = connection.prepare(`
      INSERT INTO seed_sync_candidate_sources (
        candidate_id, seed_id, seed_name, first_seen_at, last_seen_at
      ) VALUES (@candidateId, @seedId, @seedName, @recordedAt, @recordedAt)
      ON CONFLICT(candidate_id, seed_id) DO UPDATE SET
        seed_name = excluded.seed_name, last_seen_at = excluded.last_seen_at
    `);
    this.listSourcesStatement = connection.prepare(`
      SELECT seed_id, seed_name FROM seed_sync_candidate_sources
      WHERE candidate_id = ? ORDER BY seed_id
    `);
    this.mergeSourcesStatement = connection.prepare(`
      INSERT INTO seed_sync_candidate_sources (
        candidate_id, seed_id, seed_name, first_seen_at, last_seen_at
      )
      SELECT @survivorId, seed_id, seed_name, first_seen_at, last_seen_at
      FROM seed_sync_candidate_sources
      WHERE candidate_id = @redundantId
      ON CONFLICT(candidate_id, seed_id) DO UPDATE SET
        seed_name = excluded.seed_name,
        first_seen_at = MIN(seed_sync_candidate_sources.first_seen_at, excluded.first_seen_at),
        last_seen_at = MAX(seed_sync_candidate_sources.last_seen_at, excluded.last_seen_at)
    `);
    this.upsertDocumentSourceStatement = connection.prepare(`
      INSERT INTO seed_sync_candidate_document_sources (
        candidate_id, canonical_url, seed_id, seed_name, first_seen_at, last_seen_at
      ) VALUES (
        @candidateId, @canonicalUrl, @seedId, @seedName, @recordedAt, @recordedAt
      ) ON CONFLICT(candidate_id, canonical_url, seed_id) DO UPDATE SET
        seed_name = excluded.seed_name,
        last_seen_at = excluded.last_seen_at
    `);
    this.mergeDocumentSourcesStatement = connection.prepare(`
      INSERT INTO seed_sync_candidate_document_sources (
        candidate_id, canonical_url, seed_id, seed_name, first_seen_at, last_seen_at
      )
      SELECT @survivorId, canonical_url, seed_id, seed_name, first_seen_at, last_seen_at
      FROM seed_sync_candidate_document_sources
      WHERE candidate_id = @redundantId
      ON CONFLICT(candidate_id, canonical_url, seed_id) DO UPDATE SET
        seed_name = excluded.seed_name,
        first_seen_at = MIN(
          seed_sync_candidate_document_sources.first_seen_at,
          excluded.first_seen_at
        ),
        last_seen_at = MAX(
          seed_sync_candidate_document_sources.last_seen_at,
          excluded.last_seen_at
        )
    `);
    this.mergeUrlAliasesStatement = connection.prepare(`
      UPDATE seed_sync_candidate_url_aliases
      SET candidate_id = @survivorId
      WHERE candidate_id = @redundantId
    `);
    this.updateContentHashStatement = connection.prepare(`
      UPDATE seed_sync_candidates SET content_sha256 = ?, updated_at = ? WHERE id = ?
    `);
    this.listDocumentsForNoticeStatement = connection.prepare(`
      SELECT id, origin_url, content_sha256, file_path, status
      FROM documents WHERE notice_id = ?
    `);
    this.findDocumentByHashStatement = connection.prepare(`
      SELECT id, file_path, status FROM documents
      WHERE notice_id = ? AND content_sha256 = ?
      LIMIT 1
    `);
    this.findDownloadedDocumentByOriginStatement = connection.prepare(`
      SELECT id FROM documents
      WHERE notice_id = ? AND origin_url = ? AND status = 'downloaded'
      LIMIT 1
    `);
    this.deleteIncompleteDocumentsByOriginStatement = connection.prepare(`
      DELETE FROM documents
      WHERE notice_id = ? AND origin_url = ? AND status <> 'downloaded'
    `);
    this.moveDocumentStatement = connection.prepare(
      'UPDATE documents SET notice_id = ? WHERE id = ?',
    );
    this.deleteDocumentStatement = connection.prepare('DELETE FROM documents WHERE id = ?');
    this.hasDownloadedDocumentStatement = connection.prepare(`
      SELECT 1 FROM documents
      WHERE notice_id = ? AND content_sha256 = ? AND status = 'downloaded'
      LIMIT 1
    `);
    this.deleteDuplicateRunCandidatesStatement = connection.prepare(`
      DELETE FROM seed_sync_run_candidates AS redundant
      WHERE redundant.candidate_id = @redundantId
        AND EXISTS (
          SELECT 1 FROM seed_sync_run_candidates AS survivor
          WHERE survivor.run_id = redundant.run_id AND survivor.candidate_id = @survivorId
        )
    `);
    this.moveRunCandidatesStatement = connection.prepare(
      'UPDATE seed_sync_run_candidates SET candidate_id = ? WHERE candidate_id = ?',
    );
    this.deleteCandidateStatement = connection.prepare(
      'DELETE FROM seed_sync_candidates WHERE id = ?',
    );
    this.deleteNoticeStatement = connection.prepare('DELETE FROM notices WHERE id = ?');
    this.recordSeedResultStatement = connection.prepare(`
      INSERT INTO seed_sync_run_seeds (
        run_id, seed_id, state, status, discovered_count, error_code, error_detail, recorded_at
      ) VALUES (
        @runId, @seedId, @state, @status, @discoveredCount, @errorCode, @errorDetail, @recordedAt
      ) ON CONFLICT(run_id, seed_id) DO UPDATE SET
        state = excluded.state, status = excluded.status, discovered_count = excluded.discovered_count,
        error_code = excluded.error_code, error_detail = excluded.error_detail,
        recorded_at = excluded.recorded_at
    `);
    this.recordRunCandidateStatement = connection.prepare(`
      INSERT INTO seed_sync_run_candidates (
        run_id, candidate_id, classification, proposed_action, execution_outcome, document_url,
        evidence_json, reasons_json, failure_code, failure_detail, recorded_at
      ) VALUES (
        @runId, @candidateId, @classification, @proposedAction, @outcome, @documentUrl,
        @evidenceJson, @reasonsJson, @failureCode, @failureDetail, @recordedAt
      ) ON CONFLICT(run_id, candidate_id) DO UPDATE SET
        classification = excluded.classification, proposed_action = excluded.proposed_action,
        execution_outcome = excluded.execution_outcome, document_url = excluded.document_url,
        evidence_json = excluded.evidence_json, reasons_json = excluded.reasons_json,
        failure_code = excluded.failure_code, failure_detail = excluded.failure_detail,
        recorded_at = excluded.recorded_at
    `);
    this.updateCandidateOutcomeStatement = connection.prepare(`
      UPDATE seed_sync_candidates SET last_execution_outcome = ?, updated_at = ? WHERE id = ?
    `);
  }

  start(input: SeedSyncRunStartInput): string {
    const id = randomUUID();
    this.startStatement.run({
      id,
      ...input,
      selectedSeedIdsJson: JSON.stringify([...input.selectedSeedIds].sort()),
      selectedSeedCount: input.selectedSeedIds.length,
    });
    return id;
  }

  finish(input: SeedSyncRunFinishInput): void {
    this.finishStatement.run({
      id: input.id,
      status: input.status,
      finishedAt: input.finishedAt,
      ...input.counters,
      errorSummary: input.errorSummary,
    });
  }

  findCandidate(
    canonicalUrl: string,
    contentSha256: string | null,
  ): StoredSeedSyncCandidate | undefined {
    const byUrl = this.findByUrlStatement.get(canonicalUrl) as SeedSyncCandidateRow | undefined;
    const byHash =
      contentSha256 === null
        ? undefined
        : (this.findByHashStatement.get(contentSha256) as SeedSyncCandidateRow | undefined);
    // A known content hash is the stronger cross-source identity. This also
    // prevents a new URL for already-known content from becoming a second item.
    return byHash === undefined ? this.toStoredCandidate(byUrl) : this.toStoredCandidate(byHash);
  }

  upsertCandidate(input: SeedSyncCandidateUpsertInput): StoredSeedSyncCandidate {
    const { candidate } = input;
    const candidateId = this.connection.transaction(() => {
      const byUrl = this.findByUrlStatement.get(candidate.canonicalUrl) as
        | SeedSyncCandidateRow
        | undefined;
      const byHash =
        candidate.contentHash === null
          ? undefined
          : (this.findByHashStatement.get(candidate.contentHash) as
              | SeedSyncCandidateRow
              | undefined);
      const survivor = byHash ?? byUrl;
      if (byHash !== undefined && byUrl !== undefined && byHash.id !== byUrl.id) {
        this.mergeCandidates(byHash, byUrl);
      }
      const id = survivor?.id ?? input.id;
      const noticeId = survivor?.notice_id ?? input.noticeId;
      this.upsertCandidateStatement.run({
        id,
        noticeId,
        canonicalUrl: candidate.canonicalUrl,
        contentSha256: candidate.contentHash,
        title: candidate.title,
        url: candidate.url,
        date: candidate.date,
        classification: candidate.classification,
        proposedAction: candidate.proposedAction,
        evidenceJson: JSON.stringify(candidate.evidence),
        reasonsJson: JSON.stringify(candidate.reasons),
        recordedAt: input.recordedAt,
      });
      this.upsertUrlAliasStatement.run({
        candidateId: id,
        canonicalUrl: candidate.canonicalUrl,
        recordedAt: input.recordedAt,
      });
      for (const source of candidate.sourceSeeds) {
        this.upsertSourceStatement.run({
          candidateId: id,
          seedId: source.id,
          seedName: source.name,
          recordedAt: input.recordedAt,
        });
      }
      for (const document of candidate.documents) {
        for (const source of document.sourceSeeds) {
          this.upsertDocumentSourceStatement.run({
            candidateId: id,
            canonicalUrl: document.canonicalUrl,
            seedId: source.id,
            seedName: source.name,
            recordedAt: input.recordedAt,
          });
        }
      }
      return id;
    })();
    return this.toStoredCandidate(this.findByIdStatement.get(candidateId) as SeedSyncCandidateRow)!;
  }

  reconcileDownloadedCandidate(
    candidateId: string,
    contentSha256: string,
    updatedAt: string,
  ): SeedSyncCandidateReconciliation {
    return this.connection.transaction(() => {
      const current = this.findByIdStatement.get(candidateId) as SeedSyncCandidateRow | undefined;
      if (current === undefined) throw new Error(`Seed candidate not found: ${candidateId}`);
      const normalizedHash = contentSha256.toLowerCase();
      const equivalent = this.findByHashStatement.get(normalizedHash) as
        | SeedSyncCandidateRow
        | undefined;
      if (equivalent === undefined || equivalent.id === current.id) {
        this.updateContentHashStatement.run(normalizedHash, updatedAt, current.id);
        return {
          candidate: this.toStoredCandidate(
            this.findByIdStatement.get(current.id) as SeedSyncCandidateRow,
          )!,
          hadDownloadedDocument: false,
          discardedFilePaths: [],
        };
      }

      const hadDownloadedDocument =
        this.hasDownloadedDocumentStatement.get(equivalent.notice_id, normalizedHash) !== undefined;
      const discardedFilePaths = this.mergeCandidates(equivalent, current);
      return {
        candidate: this.toStoredCandidate(
          this.findByIdStatement.get(equivalent.id) as SeedSyncCandidateRow,
        )!,
        hadDownloadedDocument,
        discardedFilePaths,
      };
    })();
  }

  /*
   * Legacy direct-hash update deliberately disabled: a discovered hash must
   * always go through reconcileDownloadedCandidate() to merge URL identities.
  setCandidateContentHash(candidateId: string, contentSha256: string, updatedAt: string): void {
    if (
      this.updateContentHashStatement.run(contentSha256.toLowerCase(), updatedAt, candidateId)
        .changes !== 1
    ) {
      throw new Error(`Candidato de semente nÃ£o encontrado: ${candidateId}`);
    }
  }
  */

  recordSeedResult(input: SeedSyncSeedResultInput): void {
    this.recordSeedResultStatement.run(input);
  }

  recordRunCandidate(input: SeedSyncRunCandidateInput): void {
    this.connection.transaction(() => {
      this.recordRunCandidateStatement.run({
        ...input,
        classification: input.candidate.classification,
        proposedAction: input.candidate.proposedAction,
        evidenceJson: JSON.stringify(input.candidate.evidence),
        reasonsJson: JSON.stringify(input.candidate.reasons),
      });
      this.updateCandidateOutcomeStatement.run(input.outcome, input.recordedAt, input.candidateId);
    })();
  }

  private toStoredCandidate(
    row: SeedSyncCandidateRow | undefined,
  ): StoredSeedSyncCandidate | undefined {
    if (row === undefined) return undefined;
    const sources = this.listSourcesStatement.all(row.id) as SeedSyncCandidateSourceRow[];
    return {
      id: row.id,
      noticeId: row.notice_id,
      canonicalUrl: row.canonical_url,
      contentSha256: row.content_sha256,
      title: row.title,
      url: row.url,
      date: row.deadline_date,
      classification: row.classification,
      proposedAction: row.proposed_action,
      evidence: JSON.parse(row.evidence_json) as StoredSeedSyncCandidate['evidence'],
      reasons: JSON.parse(row.reasons_json) as string[],
      sourceSeedIds: sources.map((source) => source.seed_id),
      sourceSeedNames: sources.map((source) => source.seed_name),
      lastExecutionOutcome: row.last_execution_outcome,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /** Moves database identity, source provenance and documents atomically. */
  private mergeCandidates(
    survivor: SeedSyncCandidateRow,
    redundant: SeedSyncCandidateRow,
  ): string[] {
    if (survivor.id === redundant.id) return [];
    this.mergeSourcesStatement.run({ survivorId: survivor.id, redundantId: redundant.id });
    this.mergeDocumentSourcesStatement.run({ survivorId: survivor.id, redundantId: redundant.id });
    this.mergeUrlAliasesStatement.run({ survivorId: survivor.id, redundantId: redundant.id });

    const discardedFilePaths: string[] = [];
    const documents = this.listDocumentsForNoticeStatement.all(redundant.notice_id) as Array<{
      id: string;
      origin_url: string | null;
      content_sha256: string | null;
      file_path: string | null;
      status: DocumentInput['status'];
    }>;
    for (const document of documents) {
      const sameHash =
        document.content_sha256 === null
          ? undefined
          : (this.findDocumentByHashStatement.get(survivor.notice_id, document.content_sha256) as
              | { id: string; file_path: string | null; status: DocumentInput['status'] }
              | undefined);
      if (sameHash !== undefined) {
        if (sameHash.status !== 'downloaded' && document.status === 'downloaded') {
          this.deleteDocumentStatement.run(sameHash.id);
          this.moveDocumentStatement.run(survivor.notice_id, document.id);
        } else {
          if (
            document.status === 'downloaded' &&
            document.file_path !== null &&
            document.file_path !== sameHash.file_path
          ) {
            discardedFilePaths.push(document.file_path);
          }
          this.deleteDocumentStatement.run(document.id);
        }
        continue;
      }

      if (document.status === 'downloaded') {
        // A completed file supersedes only incomplete observations of the
        // same origin. Distinct downloaded hashes remain document revisions.
        if (document.origin_url !== null) {
          this.deleteIncompleteDocumentsByOriginStatement.run(
            survivor.notice_id,
            document.origin_url,
          );
        }
        this.moveDocumentStatement.run(survivor.notice_id, document.id);
        continue;
      }

      const downloadedAtOrigin =
        document.origin_url === null
          ? undefined
          : this.findDownloadedDocumentByOriginStatement.get(
              survivor.notice_id,
              document.origin_url,
            );
      if (downloadedAtOrigin !== undefined) {
        this.deleteDocumentStatement.run(document.id);
      } else {
        this.moveDocumentStatement.run(survivor.notice_id, document.id);
      }
    }

    this.deleteDuplicateRunCandidatesStatement.run({
      survivorId: survivor.id,
      redundantId: redundant.id,
    });
    this.moveRunCandidatesStatement.run(survivor.id, redundant.id);
    this.deleteCandidateStatement.run(redundant.id);
    this.deleteNoticeStatement.run(redundant.notice_id);
    return discardedFilePaths;
  }
}

export class SqliteAccessPolicyAuditRepository implements AccessPolicyAuditRepository {
  private readonly insertStatement;

  constructor(connection: SqliteConnection) {
    this.insertStatement = connection.prepare(`
      INSERT INTO access_policy_audits (
        id, url, origin, resource_type, rule, result, evaluated_at
      ) VALUES (
        @id, @url, @origin, @resourceType, @rule, @result, @evaluatedAt
      )
    `);
  }

  record(input: AccessPolicyAuditInput): void {
    this.insertStatement.run({ id: randomUUID(), ...input });
  }
}

export class SqliteArticleSnapshotRepository implements ArticleSnapshotRepository {
  private readonly insertStatement;
  private readonly findByNoticeAndHashStatement;
  private readonly listByNoticeStatement;

  constructor(connection: SqliteConnection) {
    this.insertStatement = connection.prepare(`
      INSERT INTO article_snapshots (
        id, notice_id, url, content_sha256, html_path, plain_text, published_at, fetched_at, http_status
      ) VALUES (
        @id, @noticeId, @url, @contentSha256, @htmlPath, @plainText, @publishedAt, @fetchedAt, @httpStatus
      )
      ON CONFLICT(notice_id, content_sha256) DO NOTHING
    `);
    this.findByNoticeAndHashStatement = connection.prepare(
      'SELECT id FROM article_snapshots WHERE notice_id = ? AND content_sha256 = ?',
    );
    this.listByNoticeStatement = connection.prepare(`
      SELECT id, notice_id, url, content_sha256, html_path, plain_text, published_at, fetched_at, http_status
      FROM article_snapshots
      WHERE notice_id = ?
      ORDER BY fetched_at, id
    `);
  }

  save(snapshot: ArticleSnapshotInput): { id: string; inserted: boolean } {
    const id = snapshot.id ?? randomUUID();
    const result = this.insertStatement.run({ ...snapshot, id });
    if (result.changes === 1) {
      return { id, inserted: true };
    }

    const existing = this.findByNoticeAndHashStatement.get(
      snapshot.noticeId,
      snapshot.contentSha256,
    ) as { id: string } | undefined;
    if (existing === undefined) {
      throw new Error('Não foi possível encontrar o snapshot de artigo após deduplicação.');
    }
    return { id: existing.id, inserted: false };
  }

  listByNoticeId(noticeId: string): ArticleSnapshotInput[] {
    return (this.listByNoticeStatement.all(noticeId) as ArticleSnapshotRow[]).map((row) => ({
      id: row.id,
      noticeId: row.notice_id,
      url: row.url,
      contentSha256: row.content_sha256,
      htmlPath: row.html_path,
      plainText: row.plain_text,
      publishedAt: row.published_at,
      fetchedAt: row.fetched_at,
      httpStatus: row.http_status,
    }));
  }
}

type DocumentRow = {
  id: string;
  notice_id: string;
  kind: DocumentInput['kind'];
  label: string;
  origin_type: DocumentInput['originType'];
  origin_url: string | null;
  final_url: string | null;
  origin_host: string | null;
  status: DocumentInput['status'];
  failure_code: string | null;
  failure_detail: string | null;
  content_sha256: string | null;
  file_path: string | null;
  mime_type: string | null;
  byte_size: number | null;
  discovered_at: string;
  downloaded_at: string | null;
  last_attempt_at: string | null;
};

type DocumentTextExtractionRow = {
  document_id: string;
  extractor_version: string;
  status: StoredDocumentTextExtraction['status'];
  plain_text: string | null;
  text_sha256: string | null;
  page_count: number;
  extracted_at: string;
};

type NoticeTagRow = {
  notice_id: string;
  slug: string;
  label: string;
  category: string;
  rule_version: string;
  source: StoredNoticeTag['source'];
  confidence: number;
  evidence: string | null;
};

type InterestProfileRow = {
  id: string;
  name: string;
  criteria_json: string;
  created_at: string;
  updated_at: string;
};

export class SqliteDocumentRepository implements DocumentRepository {
  private readonly insertStatement;
  private readonly findByHashStatement;
  private readonly findIncompleteByOriginStatement;
  private readonly updateIncompleteStatement;
  private readonly deleteIncompleteStatement;
  private readonly listStatement;
  private readonly listRetryableStatement;
  private readonly updateRetryAttemptStatement;

  constructor(connection: SqliteConnection) {
    this.insertStatement = connection.prepare(`
      INSERT INTO documents (
        id, notice_id, kind, label, origin_type, origin_url, final_url, origin_host, status,
        failure_code, failure_detail, content_sha256, file_path, mime_type, byte_size,
        discovered_at, downloaded_at, last_attempt_at
      ) VALUES (
        @id, @noticeId, @kind, @label, @originType, @originUrl, @finalUrl, @originHost, @status,
        @failureCode, @failureDetail, @contentSha256, @filePath, @mimeType, @byteSize,
        @discoveredAt, @downloadedAt, @lastAttemptAt
      ) ON CONFLICT DO NOTHING
    `);
    this.findByHashStatement = connection.prepare(
      'SELECT id FROM documents WHERE notice_id = ? AND content_sha256 = ?',
    );
    this.findIncompleteByOriginStatement = connection.prepare(`
      SELECT id FROM documents
      WHERE notice_id = ? AND origin_type = ? AND origin_url IS ?
        AND label = ? AND content_sha256 IS NULL AND status <> 'downloaded'
      ORDER BY discovered_at DESC, id DESC LIMIT 1
    `);
    this.updateIncompleteStatement = connection.prepare(`
      UPDATE documents SET
        kind = @kind,
        label = @label,
        origin_type = @originType,
        origin_url = @originUrl,
        final_url = @finalUrl,
        origin_host = @originHost,
        status = @status,
        failure_code = @failureCode,
        failure_detail = @failureDetail,
        content_sha256 = @contentSha256,
        file_path = @filePath,
        mime_type = @mimeType,
        byte_size = @byteSize,
        downloaded_at = @downloadedAt,
        last_attempt_at = @lastAttemptAt
      WHERE id = @id AND content_sha256 IS NULL AND status <> 'downloaded'
    `);
    this.deleteIncompleteStatement = connection.prepare(`
      DELETE FROM documents
      WHERE id = ? AND content_sha256 IS NULL AND status <> 'downloaded'
    `);
    this.listStatement = connection.prepare(`
      SELECT id, notice_id, kind, label, origin_type, origin_url, final_url, origin_host, status,
        failure_code, failure_detail, content_sha256, file_path, mime_type, byte_size,
        discovered_at, downloaded_at, last_attempt_at
      FROM documents WHERE notice_id = ? ORDER BY discovered_at, id
    `);
    this.listRetryableStatement = connection.prepare(`
      SELECT id, notice_id, kind, label, origin_type, origin_url, final_url, origin_host, status,
        failure_code, failure_detail, content_sha256, file_path, mime_type, byte_size,
        discovered_at, downloaded_at, last_attempt_at
      FROM documents
      WHERE status = 'failed' AND origin_type = 'remote' AND origin_url IS NOT NULL
      ORDER BY last_attempt_at, discovered_at, id
    `);
    this.updateRetryAttemptStatement = connection.prepare(`
      UPDATE documents SET
        final_url = @finalUrl,
        origin_host = @originHost,
        status = @status,
        failure_code = @failureCode,
        failure_detail = @failureDetail,
        content_sha256 = @contentSha256,
        file_path = @filePath,
        mime_type = @mimeType,
        byte_size = @byteSize,
        downloaded_at = @downloadedAt,
        last_attempt_at = @lastAttemptAt
      WHERE id = @id AND status = 'failed' AND origin_type = 'remote' AND origin_url IS NOT NULL
    `);
  }

  save(document: DocumentInput): DocumentSaveResult {
    const incomplete = this.findIncompleteByOriginStatement.get(
      document.noticeId,
      document.originType,
      document.originUrl,
      document.label,
    ) as { id: string } | undefined;
    if (document.contentSha256 === null && incomplete !== undefined) {
      this.updateIncomplete(document, incomplete.id);
      return { id: incomplete.id, inserted: false, transitioned: false };
    }
    if (document.contentSha256 !== null) {
      const existing = this.findByHashStatement.get(document.noticeId, document.contentSha256) as
        | { id: string }
        | undefined;
      if (existing !== undefined) {
        if (incomplete !== undefined) this.deleteIncompleteStatement.run(incomplete.id);
        return { id: existing.id, inserted: false, transitioned: incomplete !== undefined };
      }
      if (incomplete !== undefined) {
        this.updateIncomplete(document, incomplete.id);
        return { id: incomplete.id, inserted: false, transitioned: true };
      }
    }
    const id = document.id ?? randomUUID();
    const result = this.insertStatement.run({ ...document, id });
    if (result.changes === 1) {
      return { id, inserted: true, transitioned: false };
    }
    throw new Error('Não foi possível identificar o documento após deduplicação.');
  }

  listByNoticeId(noticeId: string): StoredDocument[] {
    return (this.listStatement.all(noticeId) as DocumentRow[]).map((row) => ({
      id: row.id,
      noticeId: row.notice_id,
      kind: row.kind,
      label: row.label,
      originType: row.origin_type,
      originUrl: row.origin_url,
      finalUrl: row.final_url,
      originHost: row.origin_host,
      status: row.status,
      failureCode: row.failure_code,
      failureDetail: row.failure_detail,
      contentSha256: row.content_sha256,
      filePath: row.file_path,
      mimeType: row.mime_type,
      byteSize: row.byte_size,
      discoveredAt: row.discovered_at,
      downloadedAt: row.downloaded_at,
      lastAttemptAt: row.last_attempt_at,
    }));
  }

  listRetryable(): StoredDocument[] {
    return this.mapDocuments(this.listRetryableStatement.all() as DocumentRow[]);
  }

  updateRetryAttempt(document: StoredDocument): void {
    const result = this.updateRetryAttemptStatement.run(document);
    if (result.changes !== 1) {
      throw new Error(`Documento não elegível para repetição: ${document.id}`);
    }
  }

  private mapDocuments(rows: readonly DocumentRow[]): StoredDocument[] {
    return rows.map((row) => ({
      id: row.id,
      noticeId: row.notice_id,
      kind: row.kind,
      label: row.label,
      originType: row.origin_type,
      originUrl: row.origin_url,
      finalUrl: row.final_url,
      originHost: row.origin_host,
      status: row.status,
      failureCode: row.failure_code,
      failureDetail: row.failure_detail,
      contentSha256: row.content_sha256,
      filePath: row.file_path,
      mimeType: row.mime_type,
      byteSize: row.byte_size,
      discoveredAt: row.discovered_at,
      downloadedAt: row.downloaded_at,
      lastAttemptAt: row.last_attempt_at,
    }));
  }

  private updateIncomplete(document: DocumentInput, id: string): void {
    const result = this.updateIncompleteStatement.run({ ...document, id });
    if (result.changes !== 1) {
      throw new Error(`Documento incompleto não encontrado para atualização: ${id}`);
    }
  }
}

export class SqliteDocumentTextExtractionRepository implements DocumentTextExtractionRepository {
  private readonly listUnprocessedStatement;
  private readonly listNeedsOcrStatement;
  private readonly saveStatement;
  private readonly findStatement;

  constructor(private readonly connection: SqliteConnection) {
    this.listUnprocessedStatement = connection.prepare(`
      SELECT d.id, d.notice_id, d.kind, d.label, d.origin_type, d.origin_url, d.final_url,
        d.origin_host, d.status, d.failure_code, d.failure_detail, d.content_sha256, d.file_path,
        d.mime_type, d.byte_size, d.discovered_at, d.downloaded_at, d.last_attempt_at
      FROM documents d
      LEFT JOIN document_text_extractions e
        ON e.document_id = d.id AND e.extractor_version = ?
      WHERE d.status = 'downloaded' AND d.file_path IS NOT NULL AND e.document_id IS NULL
      ORDER BY d.downloaded_at, d.id
    `);
    this.listNeedsOcrStatement = connection.prepare(`
      SELECT d.id, d.notice_id, d.kind, d.label, d.origin_type, d.origin_url, d.final_url,
        d.origin_host, d.status, d.failure_code, d.failure_detail, d.content_sha256, d.file_path,
        d.mime_type, d.byte_size, d.discovered_at, d.downloaded_at, d.last_attempt_at
      FROM documents d
      JOIN document_text_extractions text_layer
        ON text_layer.document_id = d.id
        AND text_layer.extractor_version = ?
        AND text_layer.status = 'needs_ocr'
      LEFT JOIN document_text_extractions ocr_layer
        ON ocr_layer.document_id = d.id
        AND ocr_layer.extractor_version = ?
      WHERE d.status = 'downloaded' AND d.file_path IS NOT NULL AND ocr_layer.document_id IS NULL
      ORDER BY d.downloaded_at, d.id
    `);
    this.saveStatement = connection.prepare(`
      INSERT INTO document_text_extractions (
        document_id, extractor_version, status, plain_text, text_sha256, page_count, extracted_at
      ) VALUES (
        @documentId, @extractorVersion, @status, @plainText, @textSha256, @pageCount, @extractedAt
      )
      ON CONFLICT(document_id, extractor_version) DO UPDATE SET
        status = excluded.status,
        plain_text = excluded.plain_text,
        text_sha256 = excluded.text_sha256,
        page_count = excluded.page_count,
        extracted_at = excluded.extracted_at
    `);
    this.findStatement = connection.prepare(`
      SELECT document_id, extractor_version, status, plain_text, text_sha256, page_count, extracted_at
      FROM document_text_extractions
      WHERE document_id = ? AND extractor_version = ?
    `);
  }

  listUnprocessedDownloadedDocuments(extractorVersion: string): StoredDocument[] {
    return this.mapDocuments(this.listUnprocessedStatement.all(extractorVersion) as DocumentRow[]);
  }

  listNeedsOcrDocuments(
    textExtractorVersion: string,
    ocrExtractorVersion: string,
  ): StoredDocument[] {
    return this.mapDocuments(
      this.listNeedsOcrStatement.all(textExtractorVersion, ocrExtractorVersion) as DocumentRow[],
    );
  }

  save(extraction: DocumentTextExtractionInput): void {
    this.saveStatement.run(extraction);
  }

  findByDocumentId(
    documentId: string,
    extractorVersion: string,
  ): StoredDocumentTextExtraction | undefined {
    const row = this.findStatement.get(documentId, extractorVersion) as
      | DocumentTextExtractionRow
      | undefined;
    return row === undefined ? undefined : this.mapExtraction(row);
  }

  private mapDocuments(rows: readonly DocumentRow[]): StoredDocument[] {
    return rows.map((row) => ({
      id: row.id,
      noticeId: row.notice_id,
      kind: row.kind,
      label: row.label,
      originType: row.origin_type,
      originUrl: row.origin_url,
      finalUrl: row.final_url,
      originHost: row.origin_host,
      status: row.status,
      failureCode: row.failure_code,
      failureDetail: row.failure_detail,
      contentSha256: row.content_sha256,
      filePath: row.file_path,
      mimeType: row.mime_type,
      byteSize: row.byte_size,
      discoveredAt: row.discovered_at,
      downloadedAt: row.downloaded_at,
      lastAttemptAt: row.last_attempt_at,
    }));
  }

  private mapExtraction(row: DocumentTextExtractionRow): StoredDocumentTextExtraction {
    return {
      documentId: row.document_id,
      extractorVersion: row.extractor_version,
      status: row.status,
      plainText: row.plain_text,
      textSha256: row.text_sha256,
      pageCount: row.page_count,
      extractedAt: row.extracted_at,
    };
  }
}

export class SqliteNoticeTagRepository implements NoticeTagRepository {
  private readonly listNoticesStatement;
  private readonly listArticleTextsStatement;
  private readonly listPdfTextsStatement;
  private readonly deleteRuleTagsStatement;
  private readonly upsertTagStatement;
  private readonly upsertNoticeTagStatement;
  private readonly listByNoticeStatement;

  constructor(private readonly connection: SqliteConnection) {
    this.listNoticesStatement = connection.prepare('SELECT id FROM notices ORDER BY id');
    this.listArticleTextsStatement = connection.prepare(`
      SELECT plain_text FROM article_snapshots
      WHERE notice_id = ? ORDER BY fetched_at DESC, id DESC
    `);
    this.listPdfTextsStatement = connection.prepare(`
      SELECT e.plain_text
      FROM document_text_extractions e
      JOIN documents d ON d.id = e.document_id
      WHERE d.notice_id = ? AND e.status = 'extracted'
      ORDER BY e.extracted_at DESC, d.id
    `);
    this.deleteRuleTagsStatement = connection.prepare(`
      DELETE FROM notice_tags
      WHERE notice_id = ? AND source IN ('article_rule', 'pdf_rule')
    `);
    this.upsertTagStatement = connection.prepare(`
      INSERT INTO tags (id, slug, label, category, rule_version)
      VALUES (@id, @slug, @label, @category, @ruleVersion)
      ON CONFLICT(slug) DO UPDATE SET
        label = excluded.label,
        category = excluded.category,
        rule_version = excluded.rule_version
    `);
    this.upsertNoticeTagStatement = connection.prepare(`
      INSERT INTO notice_tags (notice_id, tag_id, source, confidence, evidence)
      VALUES (@noticeId, (SELECT id FROM tags WHERE slug = @slug), @source, @confidence, @evidence)
      ON CONFLICT(notice_id, tag_id, source) DO UPDATE SET
        confidence = excluded.confidence,
        evidence = excluded.evidence
    `);
    this.listByNoticeStatement = connection.prepare(`
      SELECT nt.notice_id, t.slug, t.label, t.category, t.rule_version,
        nt.source, nt.confidence, nt.evidence
      FROM notice_tags nt
      JOIN tags t ON t.id = nt.tag_id
      WHERE nt.notice_id = ?
      ORDER BY t.category, t.slug, nt.source
    `);
  }

  listTaggingInputs(): TaggingInput[] {
    return (this.listNoticesStatement.all() as Array<{ id: string }>).map(({ id }) => ({
      noticeId: id,
      articleTexts: (this.listArticleTextsStatement.all(id) as Array<{ plain_text: string }>).map(
        (row) => row.plain_text,
      ),
      pdfTexts: (this.listPdfTextsStatement.all(id) as Array<{ plain_text: string }>).flatMap(
        (row) => (row.plain_text === null ? [] : [row.plain_text]),
      ),
    }));
  }

  replaceRuleTags(noticeId: string, tags: readonly NoticeTagAssignment[]): void {
    this.connection.transaction(() => {
      this.deleteRuleTagsStatement.run(noticeId);
      for (const tag of tags) {
        this.upsertTagStatement.run({ ...tag, id: randomUUID() });
        this.upsertNoticeTagStatement.run(tag);
      }
    })();
  }

  listByNoticeId(noticeId: string): StoredNoticeTag[] {
    return (this.listByNoticeStatement.all(noticeId) as NoticeTagRow[]).map((row) => ({
      noticeId: row.notice_id,
      slug: row.slug,
      label: row.label,
      category: row.category,
      ruleVersion: row.rule_version,
      source: row.source,
      confidence: row.confidence,
      evidence: row.evidence,
    }));
  }
}

export class SqliteInterestProfileRepository implements InterestProfileRepository {
  private readonly saveStatement;
  private readonly findStatement;
  private readonly listStatement;
  private readonly deleteStatement;

  constructor(private readonly connection: SqliteConnection) {
    this.saveStatement = connection.prepare(`
      INSERT INTO interest_profiles (id, name, criteria_json, created_at, updated_at)
      VALUES (@id, @name, @criteriaJson, @timestamp, @timestamp)
      ON CONFLICT(name) DO UPDATE SET
        criteria_json = excluded.criteria_json,
        updated_at = excluded.updated_at
    `);
    this.findStatement = connection.prepare(`
      SELECT id, name, criteria_json, created_at, updated_at
      FROM interest_profiles WHERE name = ? COLLATE NOCASE
    `);
    this.listStatement = connection.prepare(`
      SELECT id, name, criteria_json, created_at, updated_at
      FROM interest_profiles ORDER BY name COLLATE NOCASE, id
    `);
    this.deleteStatement = connection.prepare(
      'DELETE FROM interest_profiles WHERE name = ? COLLATE NOCASE',
    );
  }

  save(input: InterestProfileInput, timestamp: string): InterestProfile {
    const name = input.name.trim();
    this.saveStatement.run({
      id: randomUUID(),
      name,
      criteriaJson: JSON.stringify(input.criteria),
      timestamp,
    });
    const profile = this.findByName(name);
    if (profile === undefined) throw new Error(`Perfil não encontrado após salvar: ${name}`);
    return profile;
  }

  findByName(name: string): InterestProfile | undefined {
    const row = this.findStatement.get(name.trim()) as InterestProfileRow | undefined;
    return row === undefined ? undefined : this.map(row);
  }

  list(): InterestProfile[] {
    return (this.listStatement.all() as InterestProfileRow[]).map((row) => this.map(row));
  }

  deleteByName(name: string): boolean {
    return this.deleteStatement.run(name.trim()).changes === 1;
  }

  private map(row: InterestProfileRow): InterestProfile {
    let criteria: InterestProfileCriteria;
    try {
      criteria = JSON.parse(row.criteria_json) as InterestProfileCriteria;
    } catch (error) {
      throw new Error(`Critérios inválidos no perfil ${row.name}.`, { cause: error });
    }
    return {
      id: row.id,
      name: row.name,
      criteria,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
