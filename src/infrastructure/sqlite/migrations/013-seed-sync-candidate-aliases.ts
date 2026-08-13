import type { Migration } from './types.js';

/**
 * A candidate can keep receiving the same content through changing URLs.
 * Preserve every canonical URL as an identity alias, and keep the source of
 * each document separately from the candidate-wide seed provenance.
 */
export const seedSyncCandidateAliasesMigration: Migration = {
  id: '013-seed-sync-candidate-aliases',
  up: (connection) => {
    connection.exec(`
      CREATE TABLE seed_sync_candidate_url_aliases (
        candidate_id TEXT NOT NULL REFERENCES seed_sync_candidates(id) ON DELETE CASCADE,
        canonical_url TEXT NOT NULL UNIQUE,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        PRIMARY KEY (candidate_id, canonical_url)
      );
      CREATE INDEX seed_sync_candidate_url_aliases_candidate_idx
        ON seed_sync_candidate_url_aliases(candidate_id);

      INSERT INTO seed_sync_candidate_url_aliases (
        candidate_id, canonical_url, first_seen_at, last_seen_at
      )
      SELECT id, canonical_url, created_at, updated_at
      FROM seed_sync_candidates;

      CREATE TABLE seed_sync_candidate_document_sources (
        candidate_id TEXT NOT NULL REFERENCES seed_sync_candidates(id) ON DELETE CASCADE,
        canonical_url TEXT NOT NULL,
        seed_id TEXT NOT NULL REFERENCES seed_registry(id),
        seed_name TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        PRIMARY KEY (candidate_id, canonical_url, seed_id)
      );
      CREATE INDEX seed_sync_candidate_document_sources_lookup_idx
        ON seed_sync_candidate_document_sources(candidate_id, canonical_url);
    `);
  },
};
