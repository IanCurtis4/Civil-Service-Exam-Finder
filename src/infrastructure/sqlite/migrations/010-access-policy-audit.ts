import type { Migration } from './types.js';

export const accessPolicyAuditMigration: Migration = {
  id: '010-access-policy-audit',
  up: (connection) => {
    connection.exec(`
      CREATE TABLE access_policy_audits (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        origin TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        rule TEXT NOT NULL,
        result TEXT NOT NULL CHECK (result IN ('allowed', 'blocked', 'unavailable', 'redirect')),
        evaluated_at TEXT NOT NULL
      );
      CREATE INDEX access_policy_audits_origin_evaluated_idx
        ON access_policy_audits(origin, evaluated_at DESC);
    `);
  },
};
