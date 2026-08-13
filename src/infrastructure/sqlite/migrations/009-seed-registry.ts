import type { Migration } from './types.js';

export const seedRegistryMigration: Migration = {
  id: '009-seed-registry',
  up: (connection) => {
    connection.exec(`
      CREATE TABLE seed_registry (
        id TEXT PRIMARY KEY,
        definition_json TEXT NOT NULL,
        version TEXT NOT NULL,
        origin TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('active', 'invalid', 'blocked_by_robots', 'paused')),
        last_validated_at TEXT,
        validation_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX seed_registry_state_idx ON seed_registry(state);
    `);
  },
};
