import type { Migration } from './types.js';

export const documentTextExtractionsMigration: Migration = {
  id: '004-document-text-extractions',
  up: (connection) => {
    connection.exec(`
      CREATE TABLE document_text_extractions (
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        extractor_version TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('extracted', 'needs_ocr')),
        plain_text TEXT,
        text_sha256 TEXT,
        page_count INTEGER NOT NULL CHECK (page_count >= 0),
        extracted_at TEXT NOT NULL,
        PRIMARY KEY (document_id, extractor_version),
        CHECK (
          (status = 'extracted' AND plain_text IS NOT NULL AND text_sha256 IS NOT NULL)
          OR
          (status = 'needs_ocr' AND plain_text IS NULL AND text_sha256 IS NULL)
        )
      );

      CREATE INDEX document_text_extractions_status_idx
        ON document_text_extractions(status, extractor_version);
    `);
  },
};
