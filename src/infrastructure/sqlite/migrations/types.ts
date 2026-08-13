import type { SqliteConnection } from '../database.js';

export type Migration = {
  id: string;
  up: (connection: SqliteConnection) => void;
};
