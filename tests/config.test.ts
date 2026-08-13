import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadConfig } from '../src/config.js';

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('loadConfig', () => {
  it('uses defaults and accepts environment overrides', () => {
    const config = loadConfig({
      cwd: tmpdir(),
      env: {
        EXAM_FINDER_DATA_DIR: 'custom-data',
        EXAM_FINDER_LOG_LEVEL: 'debug',
      },
    });

    expect(config).toEqual({
      dataDir: 'custom-data',
      databasePath: join('custom-data', 'exam-finder.sqlite'),
      logLevel: 'debug',
    });
  });

  it('validates a local JSON file', () => {
    const directory = mkdtempSync(join(tmpdir(), 'exam-finder-config-'));
    temporaryDirectories.push(directory);
    const configPath = join(directory, 'local.json');
    writeFileSync(
      configPath,
      JSON.stringify({ dataDir: 'fixture-data', databasePath: 'fixture.sqlite', logLevel: 'warn' }),
    );

    const config = loadConfig({
      cwd: directory,
      env: { EXAM_FINDER_CONFIG: 'local.json' },
    });

    expect(config).toEqual({
      dataDir: 'fixture-data',
      databasePath: 'fixture.sqlite',
      logLevel: 'warn',
    });
  });

  it('rejects an invalid configuration', () => {
    expect(() => {
      loadConfig({
        cwd: tmpdir(),
        env: { EXAM_FINDER_LOG_LEVEL: 'verbose' },
      });
    }).toThrow('Configuração inválida');
  });
});
