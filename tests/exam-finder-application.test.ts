import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createExamFinderApplication } from '../src/application/exam-finder-application.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteCatalogRepository,
  SqliteDocumentRepository,
} from '../src/infrastructure/sqlite/repositories.js';

const directories: string[] = [];

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-application-'));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('ExamFinderApplication', () => {
  it('owns database initialization and exposes catalog and profile DTOs without repositories', () => {
    const directory = temporaryDirectory();
    const databasePath = join(directory, 'catalog.sqlite');
    const connection = openDatabase(databasePath);
    try {
      runMigrations(connection);
      const catalog = new SqliteCatalogRepository(connection);
      catalog.upsertSource({
        id: 'pci',
        name: 'PCI',
        baseUrl: 'https://www.pciconcursos.com.br/',
        createdAt: '2026-08-12T00:00:00.000Z',
      });
      const noticeId = catalog.upsertNotice({
        sourceId: 'pci',
        externalId: 'application-001',
        organization: 'Prefeitura de Exemplo',
        title: 'Analista de Sistemas',
        summary: null,
        educationLevel: 'Superior',
        vacanciesSalaryRaw: null,
        region: 'SUDESTE',
        uf: 'SP',
        registrationStart: null,
        registrationEnd: null,
        sourceOpenFlag: null,
        registrationStatus: 'unknown',
        sourceArticleUrl: 'https://www.pciconcursos.com.br/noticias/application-001',
        officialUrl: null,
        sourceUpdatedAt: null,
        firstSeenAt: '2026-08-12T00:00:00.000Z',
        lastSeenAt: '2026-08-12T00:00:00.000Z',
        rawJson: '{}',
        positions: [{ name: 'Analista de Sistemas' }],
      });
      new SqliteDocumentRepository(connection).save({
        noticeId,
        kind: 'edital',
        label: 'Edital de abertura',
        originType: 'manual',
        originUrl: null,
        finalUrl: null,
        originHost: null,
        status: 'downloaded',
        failureCode: null,
        failureDetail: null,
        contentSha256: 'document-hash',
        filePath: 'documents/application-001/edital.pdf',
        mimeType: 'application/pdf',
        byteSize: 42,
        discoveredAt: '2026-08-12T00:00:00.000Z',
        downloadedAt: '2026-08-12T00:00:00.000Z',
        lastAttemptAt: '2026-08-12T00:00:00.000Z',
      });

      const application = createExamFinderApplication({ dataDir: directory, databasePath });
      try {
        expect(application.listNotices({ uf: 'sp' })).toEqual([
          expect.objectContaining({
            id: noticeId,
            title: 'Analista de Sistemas',
            uf: 'SP',
            downloadStatus: 'downloaded',
          }),
        ]);
        const detail = application.getNotice(noticeId);
        expect(detail).toEqual(
          expect.objectContaining({
            id: noticeId,
            positions: [expect.objectContaining({ name: 'Analista de Sistemas' })],
          }),
        );
        expect(detail?.documents).toEqual([
          expect.objectContaining({ label: 'Edital de abertura', contentSha256: 'document-hash' }),
        ]);
        expect(detail?.documents[0]).not.toHaveProperty('noticeId');

        const profile = application.saveProfile('TI SP', {
          ufs: ['sp'],
          terms: ['Analista'],
        });
        expect(application.listProfiles()).toEqual([profile]);
        expect(application.getProfile('ti sp')).toEqual(profile);
        expect(application.deleteProfile('TI SP')).toBe(true);
      } finally {
        application.close();
      }
    } finally {
      connection.close();
    }
  });

  it('validates an unsupported sync source before starting a remote operation', async () => {
    const directory = temporaryDirectory();
    const application = createExamFinderApplication({
      dataDir: directory,
      databasePath: join(directory, 'catalog.sqlite'),
    });
    try {
      await expect(application.sync({ source: 'other' as never })).rejects.toThrow(
        'única fonte disponível',
      );
    } finally {
      application.close();
    }
  });

  it('exposes unsaved seed previews, history rollback and explicit profile approval', async () => {
    const directory = temporaryDirectory();
    const application = createExamFinderApplication({
      dataDir: directory,
      databasePath: join(directory, 'catalog.sqlite'),
    });
    const initial = {
      version: 'seed/v1' as const,
      id: 'application-manual-seed',
      name: 'Edital manual',
      type: 'manual' as const,
      items: [{ title: 'Edital inicial', url: 'https://example.test/edital.pdf' }],
    };
    try {
      await expect(application.previewSeedDefinition(initial)).resolves.toMatchObject({
        dryRun: true,
        candidates: [expect.objectContaining({ title: 'Edital inicial' })],
      });
      expect(application.listSeeds()).toEqual([]);

      application.addSeed(initial, 'gui');
      application.addSeed(
        {
          ...initial,
          name: 'Edital manual revisado',
          items: [{ title: 'Edital revisado', url: 'https://example.test/edital.pdf' }],
        },
        'gui',
      );
      expect(application.seedHistory(initial.id).map((version) => version.versionNumber)).toEqual([
        2, 1,
      ]);
      expect(application.restoreSeedVersion(initial.id, 1).definition.name).toBe('Edital manual');
      expect(application.seedHistory(initial.id).map((version) => version.versionNumber)).toEqual([
        3, 2, 1,
      ]);

      const profile = application.saveProfile('Perfil de teste', { terms: ['edital'] });
      expect(() =>
        application.approveSeedAutomaticDownload(initial.id, profile.name, 'CONFIRMAR'),
      ).toThrow('Confirmação explícita');
      expect(
        application.approveSeedAutomaticDownload(initial.id, profile.name, 'HABILITAR'),
      ).toMatchObject({ seedId: initial.id, profileId: profile.id });
    } finally {
      application.close();
    }
  });

  it('omits unsafe external URLs from public DTOs', () => {
    const directory = temporaryDirectory();
    const databasePath = join(directory, 'catalog.sqlite');
    const connection = openDatabase(databasePath);
    try {
      runMigrations(connection);
      const catalog = new SqliteCatalogRepository(connection);
      catalog.upsertSource({
        id: 'unsafe',
        name: 'Unsafe',
        baseUrl: 'javascript:alert(1)',
        createdAt: '2026-08-12T00:00:00.000Z',
      });
      const noticeId = catalog.upsertNotice({
        sourceId: 'unsafe',
        externalId: 'unsafe-001',
        organization: 'Órgão',
        title: 'Concurso',
        summary: null,
        educationLevel: null,
        vacanciesSalaryRaw: null,
        region: null,
        uf: null,
        registrationStart: null,
        registrationEnd: null,
        sourceOpenFlag: null,
        registrationStatus: 'unknown',
        sourceArticleUrl: 'javascript:alert(1)',
        officialUrl: 'data:text/html,unsafe',
        sourceUpdatedAt: null,
        firstSeenAt: '2026-08-12T00:00:00.000Z',
        lastSeenAt: '2026-08-12T00:00:00.000Z',
        rawJson: '{}',
        positions: [],
      });
      const application = createExamFinderApplication({ dataDir: directory, databasePath });
      try {
        expect(application.getNotice(noticeId)).toEqual(
          expect.objectContaining({
            sourceArticleUrl: null,
            officialUrl: null,
            source: expect.objectContaining({ baseUrl: null }),
          }),
        );
      } finally {
        application.close();
      }
    } finally {
      connection.close();
    }
  });
});
