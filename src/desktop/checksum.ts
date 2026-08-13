import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';

export function sha256(content: Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

export async function writeSha256Checksum(artifactPath: string): Promise<string> {
  const content = await readFile(artifactPath);
  const checksumPath = `${artifactPath}.sha256`;
  await writeFile(checksumPath, `${sha256(content)}  ${basename(artifactPath)}\n`, 'utf8');
  return checksumPath;
}

async function main(): Promise<void> {
  const outputDirectory = resolve(process.argv[2] ?? 'release');
  const entries = await readdir(outputDirectory, { withFileTypes: true });
  const artifacts = entries
    .filter((entry) => entry.isFile() && extname(entry.name).toLowerCase() === '.exe')
    .map((entry) => join(outputDirectory, entry.name));
  if (artifacts.length !== 1) {
    throw new Error(
      `Era esperado exatamente um executável em ${outputDirectory}; encontrados ${artifacts.length}.`,
    );
  }
  const checksumPath = await writeSha256Checksum(artifacts[0]!);
  process.stdout.write(`Checksum SHA-256 salvo em ${checksumPath}\n`);
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  });
}
