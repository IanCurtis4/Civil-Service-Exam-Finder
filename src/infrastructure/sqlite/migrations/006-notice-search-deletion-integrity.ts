import type { Migration } from './types.js';

const indexedNotice = (noticeId: string) => `
  INSERT INTO notice_search (notice_id, title, organization, positions, text)
  SELECT n.id, n.title, n.organization,
    COALESCE((
      SELECT group_concat(p.name, ' ') FROM positions p WHERE p.notice_id = n.id
    ), ''),
    COALESCE((
      SELECT group_concat(a.plain_text, ' ') FROM article_snapshots a WHERE a.notice_id = n.id
    ), '') || ' ' || COALESCE((
      SELECT group_concat(e.plain_text, ' ')
      FROM document_text_extractions e
      JOIN documents d ON d.id = e.document_id
      WHERE d.notice_id = n.id AND e.status = 'extracted'
    ), '')
  FROM notices n WHERE n.id = ${noticeId};
`;

export const noticeSearchDeletionIntegrityMigration: Migration = {
  id: '006-notice-search-deletion-integrity',
  up: (connection) => {
    connection.exec(`
      DROP TRIGGER notices_search_insert;
      DROP TRIGGER notices_search_update;
      DROP TRIGGER extraction_search_insert;
      DROP TRIGGER extraction_search_update;
      DROP TRIGGER extraction_search_delete;

      CREATE TRIGGER notices_search_insert AFTER INSERT ON notices BEGIN
        DELETE FROM notice_search WHERE notice_id = NEW.id;
        ${indexedNotice('NEW.id')}
      END;
      CREATE TRIGGER notices_search_update AFTER UPDATE OF id, title, organization ON notices BEGIN
        DELETE FROM notice_search WHERE notice_id = OLD.id;
        DELETE FROM notice_search WHERE notice_id = NEW.id;
        ${indexedNotice('NEW.id')}
      END;
      CREATE TRIGGER notices_search_delete AFTER DELETE ON notices BEGIN
        DELETE FROM notice_search WHERE notice_id = OLD.id;
      END;

      CREATE TRIGGER documents_search_delete AFTER DELETE ON documents BEGIN
        DELETE FROM notice_search WHERE notice_id = OLD.notice_id;
        ${indexedNotice('OLD.notice_id')}
      END;
      CREATE TRIGGER documents_search_move AFTER UPDATE OF notice_id ON documents BEGIN
        DELETE FROM notice_search WHERE notice_id = OLD.notice_id;
        ${indexedNotice('OLD.notice_id')}
        DELETE FROM notice_search WHERE notice_id = NEW.notice_id;
        ${indexedNotice('NEW.notice_id')}
      END;

      CREATE TRIGGER extraction_search_insert AFTER INSERT ON document_text_extractions BEGIN
        DELETE FROM notice_search
        WHERE notice_id = (SELECT notice_id FROM documents WHERE id = NEW.document_id);
        ${indexedNotice('(SELECT notice_id FROM documents WHERE id = NEW.document_id)')}
      END;
      CREATE TRIGGER extraction_search_update AFTER UPDATE ON document_text_extractions BEGIN
        DELETE FROM notice_search
        WHERE notice_id = (SELECT notice_id FROM documents WHERE id = OLD.document_id);
        ${indexedNotice('(SELECT notice_id FROM documents WHERE id = OLD.document_id)')}
        DELETE FROM notice_search
        WHERE notice_id = (SELECT notice_id FROM documents WHERE id = NEW.document_id);
        ${indexedNotice('(SELECT notice_id FROM documents WHERE id = NEW.document_id)')}
      END;
      CREATE TRIGGER extraction_search_delete AFTER DELETE ON document_text_extractions BEGIN
        DELETE FROM notice_search
        WHERE notice_id = (SELECT notice_id FROM documents WHERE id = OLD.document_id);
        ${indexedNotice('(SELECT notice_id FROM documents WHERE id = OLD.document_id)')}
      END;

      DELETE FROM notice_search;
      ${indexedNotice('n.id')}
    `);
  },
};
