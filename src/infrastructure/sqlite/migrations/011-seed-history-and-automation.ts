import type { Migration } from './types.js';

/**
 * Seed registry rows predate the GUI. Keep their current definition as version
 * one before future edits append immutable snapshots.
 */
export const seedHistoryAndAutomationMigration: Migration = {
  id: '011-seed-history-and-automation',
  up: (connection) => {
    connection.exec(`
      CREATE TABLE seed_versions (
        seed_id TEXT NOT NULL REFERENCES seed_registry(id) ON DELETE CASCADE,
        version_number INTEGER NOT NULL CHECK (version_number > 0),
        definition_json TEXT NOT NULL,
        origin TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (seed_id, version_number)
      );
      CREATE INDEX seed_versions_seed_created_idx ON seed_versions(seed_id, created_at DESC);

      INSERT INTO seed_versions (seed_id, version_number, definition_json, origin, created_at)
      SELECT id, 1, definition_json, origin, created_at
      FROM seed_registry;

      CREATE TABLE seed_profile_automation_approvals (
        seed_id TEXT NOT NULL REFERENCES seed_registry(id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES interest_profiles(id) ON DELETE CASCADE,
        approved_at TEXT NOT NULL,
        PRIMARY KEY (seed_id, profile_id)
      );
    `);
  },
};
