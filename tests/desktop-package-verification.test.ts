import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { sha256, writeSha256Checksum } from '../src/desktop/checksum.js';
import { verifyDesktopPackage } from '../src/desktop/package-verification.js';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (directory) => rm(directory, { recursive: true })),
  );
});

describe('desktop package verification', () => {
  it('writes and verifies the artifact checksum and x64 SQLite native binding', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'exam-finder-package-'));
    directories.push(directory);
    const artifactPath = join(directory, 'CivilServiceExamFinder-0.1.0-win-x64.exe');
    await writeFile(artifactPath, 'portable-app', 'utf8');
    const nativePath = join(
      directory,
      'win-unpacked',
      'resources',
      'app.asar.unpacked',
      'node_modules',
      'better-sqlite3',
      'prebuilds',
      'win32-x64.node',
    );
    await mkdir(join(nativePath, '..'), { recursive: true });
    await writeFile(nativePath, 'native', 'utf8');

    const checksumPath = await writeSha256Checksum(artifactPath);
    await expect(verifyDesktopPackage(directory)).resolves.toEqual({
      artifactPath,
      checksumPath,
      nativeSqlitePath: nativePath,
    });
    expect(sha256(Buffer.from('portable-app'))).toBe(
      'dbc8c509531ed03734cdb7b1a5967c75b41a7d87ef2b75da442f16a8f3c68e6c',
    );
  });

  it('rejects artifacts whose checksum does not match', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'exam-finder-package-'));
    directories.push(directory);
    const artifactPath = join(directory, 'CivilServiceExamFinder-0.1.0-win-x64.exe');
    await writeFile(artifactPath, 'portable-app', 'utf8');
    await writeFile(`${artifactPath}.sha256`, `0${'0'.repeat(63)}  broken.exe\n`, 'utf8');
    const nativePath = join(
      directory,
      'win-unpacked',
      'resources',
      'app.asar.unpacked',
      'node_modules',
      'better-sqlite3',
      'prebuilds',
      'win32-x64.node',
    );
    await mkdir(join(nativePath, '..'), { recursive: true });
    await writeFile(nativePath, 'native', 'utf8');

    await expect(verifyDesktopPackage(directory)).rejects.toThrow('Checksum inv\u00e1lido');
  });
});
