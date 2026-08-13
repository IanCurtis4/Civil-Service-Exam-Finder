import type { Migration } from './types.js';

export const documentOriginTypeMigration: Migration = {
  id: '002-document-origin-type',
  up: (connection) => {
    connection.exec(`
      ALTER TABLE documents
      ADD COLUMN origin_type TEXT NOT NULL DEFAULT 'remote' CHECK (origin_type IN ('remote', 'manual'));
    `);
  },
};
