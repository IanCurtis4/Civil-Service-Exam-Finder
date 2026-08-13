import type { Migration } from './types.js';

export const interestProfilesMigration: Migration = {
  id: '007-interest-profiles',
  up: (connection) => {
    connection.exec(`
      CREATE TABLE interest_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        criteria_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  },
};
