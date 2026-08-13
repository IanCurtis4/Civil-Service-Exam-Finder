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

export const noticeSearchFtsMigration: Migration = {
  id: '005-notice-search-fts',
  up: (connection) => {
    connection.exec(`
      CREATE VIRTUAL TABLE notice_search USING fts5(
        notice_id UNINDEXED,
        title,
        organization,
        positions,
        text,
        tokenize = 'unicode61 remove_diacritics 2'
      );

      CREATE TRIGGER notices_search_insert AFTER INSERT ON notices BEGIN
        ${indexedNotice('NEW.id')}
      END;
      CREATE TRIGGER notices_search_update AFTER UPDATE OF title, organization ON notices BEGIN
        DELETE FROM notice_search WHERE notice_id = NEW.id;
        ${indexedNotice('NEW.id')}
      END;

      CREATE TRIGGER positions_search_insert AFTER INSERT ON positions BEGIN
        DELETE FROM notice_search WHERE notice_id = NEW.notice_id;
        ${indexedNotice('NEW.notice_id')}
      END;
      CREATE TRIGGER positions_search_update AFTER UPDATE ON positions BEGIN
        DELETE FROM notice_search WHERE notice_id = OLD.notice_id;
        ${indexedNotice('OLD.notice_id')}
        DELETE FROM notice_search WHERE notice_id = NEW.notice_id;
        ${indexedNotice('NEW.notice_id')}
      END;
      CREATE TRIGGER positions_search_delete AFTER DELETE ON positions BEGIN
        DELETE FROM notice_search WHERE notice_id = OLD.notice_id;
        ${indexedNotice('OLD.notice_id')}
      END;

      CREATE TRIGGER article_search_insert AFTER INSERT ON article_snapshots BEGIN
        DELETE FROM notice_search WHERE notice_id = NEW.notice_id;
        ${indexedNotice('NEW.notice_id')}
      END;
      CREATE TRIGGER article_search_update AFTER UPDATE ON article_snapshots BEGIN
        DELETE FROM notice_search WHERE notice_id = OLD.notice_id;
        ${indexedNotice('OLD.notice_id')}
        DELETE FROM notice_search WHERE notice_id = NEW.notice_id;
        ${indexedNotice('NEW.notice_id')}
      END;
      CREATE TRIGGER article_search_delete AFTER DELETE ON article_snapshots BEGIN
        DELETE FROM notice_search WHERE notice_id = OLD.notice_id;
        ${indexedNotice('OLD.notice_id')}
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

      ${indexedNotice('n.id')}
    `);
  },
};
