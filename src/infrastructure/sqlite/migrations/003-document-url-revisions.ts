import type { Migration } from './types.js';

export const documentUrlRevisionsMigration: Migration = {
  id: '003-document-url-revisions',
  up: (connection) => {
    connection.exec('DROP INDEX documents_notice_origin_url_unique;');
  },
};
