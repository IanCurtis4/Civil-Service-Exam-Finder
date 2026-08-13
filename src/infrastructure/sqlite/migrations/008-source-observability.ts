import type { Migration } from './types.js';

export const sourceObservabilityMigration: Migration = {
  id: '008-source-observability',
  up: (connection) => {
    connection.exec(`
      CREATE TABLE source_observations (
        id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL REFERENCES sources(id),
        observed_at TEXT NOT NULL,
        discovered_count INTEGER NOT NULL CHECK (discovered_count >= 0),
        parsed_count INTEGER NOT NULL CHECK (parsed_count >= 0),
        parser_failure_count INTEGER NOT NULL CHECK (parser_failure_count >= 0),
        saved_count INTEGER NOT NULL CHECK (saved_count >= 0),
        CHECK (parsed_count + parser_failure_count <= discovered_count),
        CHECK (saved_count <= parsed_count)
      );
      CREATE INDEX source_observations_source_observed_idx
        ON source_observations(source_id, observed_at DESC);
    `);
  },
};
