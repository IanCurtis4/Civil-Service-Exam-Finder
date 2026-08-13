import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  RELEASE_INTEGRITY_FILES,
  RELEASE_INTEGRITY_MANIFEST,
  renderReleaseIntegrityManifest,
  writeReleaseIntegrityManifest,
} from '../src/release/integrity-manifest.js';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (directory) => rm(directory, { recursive: true })),
  );
});

describe('release integrity manifest', () => {
  it('hashes every distributed entry point, including the desktop main process', async () => {
    const root = await mkdtemp(join(tmpdir(), 'exam-finder-release-manifest-'));
    directories.push(root);
    await Promise.all(
      RELEASE_INTEGRITY_FILES.map(async (relativePath) => {
        const path = join(root, relativePath);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, `content:${relativePath}`, 'utf8');
      }),
    );

    const rendered = await renderReleaseIntegrityManifest(root);
    expect(rendered).toContain('dist/desktop/main.js');
    for (const relativePath of RELEASE_INTEGRITY_FILES) expect(rendered).toContain(relativePath);

    const path = await writeReleaseIntegrityManifest(root);
    await expect(readFile(path, 'utf8')).resolves.toBe(rendered);
    expect(path).toBe(join(root, RELEASE_INTEGRITY_MANIFEST));
  });
});
