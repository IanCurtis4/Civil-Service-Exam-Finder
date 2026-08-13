import type { SqliteConnection } from '../database.js';
import { initialMigration } from './001-initial.js';
import { documentOriginTypeMigration } from './002-document-origin-type.js';
import { documentUrlRevisionsMigration } from './003-document-url-revisions.js';
import { documentTextExtractionsMigration } from './004-document-text-extractions.js';
import { noticeSearchFtsMigration } from './005-notice-search-fts.js';
import { noticeSearchDeletionIntegrityMigration } from './006-notice-search-deletion-integrity.js';
import { interestProfilesMigration } from './007-interest-profiles.js';
import { sourceObservabilityMigration } from './008-source-observability.js';
import { seedRegistryMigration } from './009-seed-registry.js';
import { accessPolicyAuditMigration } from './010-access-policy-audit.js';
import { seedHistoryAndAutomationMigration } from './011-seed-history-and-automation.js';
import { authorizedSeedSyncMigration } from './012-authorized-seed-sync.js';
import { seedSyncCandidateAliasesMigration } from './013-seed-sync-candidate-aliases.js';
import type { Migration } from './types.js';

const migrations: readonly Migration[] = [
  initialMigration,
  documentOriginTypeMigration,
  documentUrlRevisionsMigration,
  documentTextExtractionsMigration,
  noticeSearchFtsMigration,
  noticeSearchDeletionIntegrityMigration,
  interestProfilesMigration,
  sourceObservabilityMigration,
  seedRegistryMigration,
  accessPolicyAuditMigration,
  seedHistoryAndAutomationMigration,
  authorizedSeedSyncMigration,
  seedSyncCandidateAliasesMigration,
];

export function runMigrations(connection: SqliteConnection): string[] {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const hasMigration = connection.prepare('SELECT 1 FROM schema_migrations WHERE id = ?');
  const recordMigration = connection.prepare(
    'INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)',
  );
  const applied: string[] = [];

  for (const migration of migrations) {
    if (hasMigration.get(migration.id) !== undefined) {
      continue;
    }

    connection.transaction(() => {
      migration.up(connection);
      recordMigration.run(migration.id, new Date().toISOString());
    })();
    applied.push(migration.id);
  }

  return applied;
}
