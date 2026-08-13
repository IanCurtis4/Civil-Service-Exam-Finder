import type { Migration } from './types.js';

export const initialMigration: Migration = {
  id: '001-initial',
  up: (connection) => {
    connection.exec(`
      CREATE TABLE sources (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        base_url TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE sync_runs (
        id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL REFERENCES sources(id),
        started_at TEXT NOT NULL,
        finished_at TEXT,
        status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
        discovered_count INTEGER NOT NULL DEFAULT 0 CHECK (discovered_count >= 0),
        saved_count INTEGER NOT NULL DEFAULT 0 CHECK (saved_count >= 0),
        downloaded_count INTEGER NOT NULL DEFAULT 0 CHECK (downloaded_count >= 0),
        failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
        raw_payload_path TEXT,
        error_summary TEXT
      );

      CREATE TABLE notices (
        id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL REFERENCES sources(id),
        external_id TEXT NOT NULL,
        organization TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT,
        education_level TEXT,
        vacancies_salary_raw TEXT,
        region TEXT,
        uf TEXT,
        registration_start TEXT,
        registration_end TEXT,
        source_open_flag INTEGER CHECK (source_open_flag IN (0, 1)),
        registration_status TEXT NOT NULL CHECK (registration_status IN ('upcoming', 'open', 'closed', 'unknown')),
        source_article_url TEXT NOT NULL,
        official_url TEXT,
        source_updated_at TEXT,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        raw_json TEXT NOT NULL,
        UNIQUE (source_id, external_id)
      );

      CREATE TABLE positions (
        id TEXT PRIMARY KEY,
        notice_id TEXT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        normalized_name TEXT NOT NULL CHECK (normalized_name <> ''),
        UNIQUE (notice_id, normalized_name)
      );

      CREATE TABLE article_snapshots (
        id TEXT PRIMARY KEY,
        notice_id TEXT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        content_sha256 TEXT NOT NULL,
        html_path TEXT NOT NULL,
        plain_text TEXT NOT NULL,
        published_at TEXT,
        fetched_at TEXT NOT NULL,
        http_status INTEGER NOT NULL,
        UNIQUE (notice_id, content_sha256)
      );

      CREATE TABLE documents (
        id TEXT PRIMARY KEY,
        notice_id TEXT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('edital', 'retificacao', 'anexo', 'unknown')),
        label TEXT NOT NULL,
        origin_url TEXT,
        final_url TEXT,
        origin_host TEXT,
        status TEXT NOT NULL CHECK (status IN ('discovered', 'downloaded', 'pending_manual', 'failed', 'rejected')),
        failure_code TEXT,
        failure_detail TEXT,
        content_sha256 TEXT,
        file_path TEXT,
        mime_type TEXT,
        byte_size INTEGER CHECK (byte_size IS NULL OR byte_size >= 0),
        discovered_at TEXT NOT NULL,
        downloaded_at TEXT,
        last_attempt_at TEXT
      );

      CREATE TABLE tags (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        category TEXT NOT NULL,
        rule_version TEXT NOT NULL
      );

      CREATE TABLE notice_tags (
        notice_id TEXT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
        tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        source TEXT NOT NULL CHECK (source IN ('pci', 'article_rule', 'pdf_rule', 'manual', 'model')),
        confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
        evidence TEXT,
        PRIMARY KEY (notice_id, tag_id, source)
      );

      CREATE INDEX notices_registration_status_idx ON notices(registration_status);
      CREATE INDEX notices_registration_end_idx ON notices(registration_end);
      CREATE INDEX notices_uf_idx ON notices(uf);
      CREATE INDEX notices_last_seen_at_idx ON notices(last_seen_at);
      CREATE INDEX documents_notice_origin_url_idx ON documents(notice_id, origin_url);
      CREATE UNIQUE INDEX documents_notice_origin_url_unique
        ON documents(notice_id, origin_url)
        WHERE origin_url IS NOT NULL;
      CREATE UNIQUE INDEX documents_notice_content_sha256_unique
        ON documents(notice_id, content_sha256)
        WHERE content_sha256 IS NOT NULL;
    `);
  },
};
