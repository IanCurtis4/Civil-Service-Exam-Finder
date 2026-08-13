import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ManageInterestProfilesService } from '../src/application/manage-interest-profiles.js';
import { PruneRawCacheService } from '../src/application/prune-raw-cache.js';
import { matchesInterestProfile } from '../src/domain/interest-profile.js';
import type { NoticeUpsertInput } from '../src/domain/catalog.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import { SqliteInterestProfileRepository } from '../src/infrastructure/sqlite/repositories.js';

const directories: string[] = [];

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-profile-'));
  directories.push(directory);
  return directory;
}

function notice(overrides: Partial<NoticeUpsertInput> = {}): NoticeUpsertInput {
  return {
    sourceId: 'pci',
    externalId: 'external-001',
    organization: 'Prefeitura de Exemplo',
    title: 'Concurso para Analista de Sistemas',
    summary: 'Vagas para tecnologia da informação',
    educationLevel: 'Superior',
    vacanciesSalaryRaw: null,
    region: 'SUDESTE',
    uf: 'SP',
    registrationStart: null,
    registrationEnd: null,
    sourceOpenFlag: null,
    registrationStatus: 'unknown',
    sourceArticleUrl: 'https://example.test/noticia',
    officialUrl: null,
    sourceUpdatedAt: null,
    firstSeenAt: '2026-08-12T00:00:00.000Z',
    lastSeenAt: '2026-08-12T00:00:00.000Z',
    rawJson: '{}',
    positions: [{ name: 'Analista de Sistemas' }],
    ...overrides,
  };
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('interest profiles', () => {
  it('persists named criteria and matches only metadata that satisfies every criterion', () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new ManageInterestProfilesService(
        new SqliteInterestProfileRepository(connection),
        () => new Date('2026-08-12T12:00:00.000Z'),
      );
      const profile = profiles.save('TI Sudeste', {
        ufs: ['mg', 'SP', 'sp'],
        education: 'Superior',
        terms: ['Analista', 'Sistemas'],
      });
      expect(profile).toMatchObject({
        name: 'TI Sudeste',
        criteria: { ufs: ['MG', 'SP'], education: 'Superior', terms: ['analista', 'sistemas'] },
      });
      expect(matchesInterestProfile(notice(), profile)).toBe(true);
      expect(
        matchesInterestProfile(
          notice({
            title: 'Analista',
            organization: 'Prefeitura de Sistemas',
            summary: null,
            positions: [{ name: 'Assistente' }],
          }),
          profile,
        ),
      ).toBe(false);
      expect(
        matchesInterestProfile(
          notice({
            title: 'Analista',
            organization: 'Prefeitura de Exemplo',
            summary: null,
            positions: [{ name: 'Sistemas' }],
          }),
          profile,
        ),
      ).toBe(true);
      expect(
        matchesInterestProfile(
          notice({
            title: 'Analista',
            organization: 'Prefeitura de Exemplo',
            summary: null,
            positions: [{ name: 'de Sistemas' }],
          }),
          profiles.save('Frase completa', { terms: ['analista de sistemas'] }),
        ),
      ).toBe(false);
      expect(matchesInterestProfile(notice({ uf: 'SC' }), profile)).toBe(false);
      expect(matchesInterestProfile(notice({ educationLevel: 'Médio' }), profile)).toBe(false);
      expect(
        matchesInterestProfile(
          notice({ title: 'Assistente Administrativo', positions: [{ name: 'Assistente' }] }),
          profile,
        ),
      ).toBe(false);
      expect(
        matchesInterestProfile(
          notice({ title: 'Concurso para Administrativo', positions: [{ name: 'Assistente' }] }),
          profiles.save('Sigla', { terms: ['TI'] }),
        ),
      ).toBe(false);

      const updated = profiles.save('ti sudeste', { ufs: ['SP'] });
      expect(updated.id).toBe(profile.id);
      expect(updated.criteria).toEqual({ ufs: ['SP'], education: null, terms: [] });
      expect(profiles.list()).toHaveLength(3);
      expect(profiles.delete('TI SUDESTE')).toBe(true);
      expect(profiles.show('ti sudeste')).toBeUndefined();
      expect(() => profiles.save('vazio', {})).toThrow('ao menos um critério');
    } finally {
      connection.close();
    }
  });

  it('deduplicates equivalent terms regardless of case, accents, or whitespace', () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new ManageInterestProfilesService(
        new SqliteInterestProfileRepository(connection),
        () => new Date('2026-08-12T12:00:00.000Z'),
      );

      const profile = profiles.save('TI normalizada', {
        terms: ['\u00c1n\u00e1lise', ' analise ', 'SISTEMAS', 'sistemas\n'],
      });

      expect(profile.criteria.terms).toEqual(['analise', 'sistemas']);
      expect(
        matchesInterestProfile(
          notice({ title: 'Analise de Sistemas', positions: [{ name: 'Assistente' }] }),
          profile,
        ),
      ).toBe(true);
    } finally {
      connection.close();
    }
  });

  it('persists normalized targeting rules and explicit synonym mappings', () => {
    const directory = temporaryDirectory();
    const connection = openDatabase(join(directory, 'catalog.sqlite'));
    try {
      runMigrations(connection);
      const profiles = new ManageInterestProfilesService(
        new SqliteInterestProfileRepository(connection),
        () => new Date('2026-08-13T12:00:00.000Z'),
      );

      const saved = profiles.save('Pos graduacao', {
        terms: [' Mestrado '],
        optionalTerms: ['Computacao', 'computacao'],
        excludedTerms: ['encerrado'],
        organizations: ['Universidade Federal'],
        opportunityTypes: ['mestrado'],
        areas: ['Tecnologia'],
        audiences: ['servidores'],
        locations: ['SP'],
        deadlineStatuses: ['open'],
        documentKinds: ['edital'],
        synonyms: { gestao: ['Administracao', ' administracao '] },
      });

      expect(saved.criteria).toMatchObject({
        terms: ['mestrado'],
        optionalTerms: ['computacao'],
        excludedTerms: ['encerrado'],
        organizations: ['universidade federal'],
        opportunityTypes: ['mestrado'],
        areas: ['tecnologia'],
        audiences: ['servidores'],
        locations: ['sp'],
        deadlineStatuses: ['open'],
        documentKinds: ['edital'],
        synonyms: { gestao: ['administracao'] },
      });
      expect(() =>
        profiles.save('Invalido', { opportunityTypes: ['evento' as 'concurso'] }),
      ).toThrow('invalido');
      expect(() =>
        profiles.save('Somente sinonimo', { synonyms: { ti: ['informatica'] } }),
      ).toThrow('ao menos um');
    } finally {
      connection.close();
    }
  });
});

describe('PruneRawCacheService', () => {
  it('previews raw-cache cleanup and removes only the confirmed candidates', () => {
    const directory = temporaryDirectory();
    const rawDirectory = join(directory, 'raw', 'sync');
    const oldFile = join(rawDirectory, 'old.json');
    const recentFile = join(rawDirectory, 'recent.json');
    mkdirSync(rawDirectory, { recursive: true });
    writeFileSync(oldFile, 'old');
    writeFileSync(recentFile, 'recent');
    utimesSync(oldFile, new Date('2026-07-01T00:00:00.000Z'), new Date('2026-07-01T00:00:00.000Z'));
    utimesSync(
      recentFile,
      new Date('2026-08-11T00:00:00.000Z'),
      new Date('2026-08-11T00:00:00.000Z'),
    );
    const service = new PruneRawCacheService(directory, () => new Date('2026-08-12T12:00:00.000Z'));

    expect(service.prune(30)).toMatchObject({
      mode: 'preview',
      candidateCount: 1,
      candidateBytes: 3,
      removedCount: 0,
      paths: ['sync/old.json'],
    });
    expect(service.prune(30, true)).toMatchObject({
      mode: 'applied',
      removedCount: 1,
      removedBytes: 3,
    });
    expect(service.prune(30)).toMatchObject({ candidateCount: 0 });
    expect(() => service.prune(0)).toThrow('maior que zero');
  });
});
