import type { Migration } from './types.js';

/**
 * T24 keeps the auditable, lightweight targeting result apart from the
 * catalog record and the optional downloaded document.
 */
export const authorizedSeedSyncMigration: Migration = {
  id: '012-authorized-seed-sync',
  up: (connection) => {
    connection.exec(`
      CREATE TABLE seed_sync_runs (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES interest_profiles(id),
        profile_name TEXT NOT NULL,
        selected_seed_ids_json TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
        selected_seed_count INTEGER NOT NULL DEFAULT 0 CHECK (selected_seed_count >= 0),
        active_seed_count INTEGER NOT NULL DEFAULT 0 CHECK (active_seed_count >= 0),
        discovered_count INTEGER NOT NULL DEFAULT 0 CHECK (discovered_count >= 0),
        candidate_count INTEGER NOT NULL DEFAULT 0 CHECK (candidate_count >= 0),
        matched_count INTEGER NOT NULL DEFAULT 0 CHECK (matched_count >= 0),
        uncertain_count INTEGER NOT NULL DEFAULT 0 CHECK (uncertain_count >= 0),
        rejected_count INTEGER NOT NULL DEFAULT 0 CHECK (rejected_count >= 0),
        authorized_count INTEGER NOT NULL DEFAULT 0 CHECK (authorized_count >= 0),
        downloaded_count INTEGER NOT NULL DEFAULT 0 CHECK (downloaded_count >= 0),
        already_downloaded_count INTEGER NOT NULL DEFAULT 0 CHECK (already_downloaded_count >= 0),
        pending_authorization_count INTEGER NOT NULL DEFAULT 0 CHECK (pending_authorization_count >= 0),
        manual_review_count INTEGER NOT NULL DEFAULT 0 CHECK (manual_review_count >= 0),
        blocked_count INTEGER NOT NULL DEFAULT 0 CHECK (blocked_count >= 0),
        failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
        error_summary TEXT
      );
      CREATE INDEX seed_sync_runs_profile_started_idx
        ON seed_sync_runs(profile_id, started_at DESC);

      CREATE TABLE seed_sync_candidates (
        id TEXT PRIMARY KEY,
        notice_id TEXT NOT NULL UNIQUE REFERENCES notices(id) ON DELETE CASCADE,
        canonical_url TEXT NOT NULL UNIQUE,
        content_sha256 TEXT,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        deadline_date TEXT,
        classification TEXT NOT NULL CHECK (classification IN ('matched', 'uncertain', 'rejected')),
        proposed_action TEXT NOT NULL CHECK (proposed_action IN ('download', 'manual_review', 'do_not_download')),
        evidence_json TEXT NOT NULL,
        reasons_json TEXT NOT NULL,
        last_execution_outcome TEXT NOT NULL CHECK (last_execution_outcome IN (
          'downloaded', 'already_downloaded', 'pending_authorization', 'manual_review',
          'rejected', 'not_downloaded', 'blocked', 'failed'
        )),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX seed_sync_candidates_content_sha256_unique
        ON seed_sync_candidates(content_sha256) WHERE content_sha256 IS NOT NULL;

      CREATE TABLE seed_sync_candidate_sources (
        candidate_id TEXT NOT NULL REFERENCES seed_sync_candidates(id) ON DELETE CASCADE,
        seed_id TEXT NOT NULL REFERENCES seed_registry(id),
        seed_name TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        PRIMARY KEY (candidate_id, seed_id)
      );

      CREATE TABLE seed_sync_run_seeds (
        run_id TEXT NOT NULL REFERENCES seed_sync_runs(id) ON DELETE CASCADE,
        seed_id TEXT NOT NULL REFERENCES seed_registry(id),
        state TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('succeeded', 'blocked', 'failed', 'skipped')),
        discovered_count INTEGER NOT NULL DEFAULT 0 CHECK (discovered_count >= 0),
        error_code TEXT,
        error_detail TEXT,
        recorded_at TEXT NOT NULL,
        PRIMARY KEY (run_id, seed_id)
      );

      CREATE TABLE seed_sync_run_candidates (
        run_id TEXT NOT NULL REFERENCES seed_sync_runs(id) ON DELETE CASCADE,
        candidate_id TEXT NOT NULL REFERENCES seed_sync_candidates(id) ON DELETE CASCADE,
        classification TEXT NOT NULL CHECK (classification IN ('matched', 'uncertain', 'rejected')),
        proposed_action TEXT NOT NULL CHECK (proposed_action IN ('download', 'manual_review', 'do_not_download')),
        execution_outcome TEXT NOT NULL CHECK (execution_outcome IN (
          'downloaded', 'already_downloaded', 'pending_authorization', 'manual_review',
          'rejected', 'not_downloaded', 'blocked', 'failed'
        )),
        document_url TEXT,
        evidence_json TEXT NOT NULL,
        reasons_json TEXT NOT NULL,
        failure_code TEXT,
        failure_detail TEXT,
        recorded_at TEXT NOT NULL,
        PRIMARY KEY (run_id, candidate_id)
      );
    `);
  },
};
