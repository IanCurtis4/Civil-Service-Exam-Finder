import { createHash } from 'node:crypto';
import { access, readdir, readFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';

export type DesktopPackageVerification = {
  artifactPath: string;
  checksumPath: string;
  nativeSqlitePath: string;
};

/** Ensures a Windows x64 artifact contains the native SQLite binding it needs. */
export async function verifyDesktopPackage(
  outputDirectory: string,
): Promise<DesktopPackageVerification> {
  const resolvedOutputDirectory = resolve(outputDirectory);
  const entries = await readdir(resolvedOutputDirectory, { withFileTypes: true });
  const artifacts = entries
    .filter((entry) => entry.isFile() && extname(entry.name).toLowerCase() === '.exe')
    .map((entry) => join(resolvedOutputDirectory, entry.name));
  if (artifacts.length !== 1) {
    throw new Error(
      `Era esperado exatamente um executável em ${resolvedOutputDirectory}; encontrados ${artifacts.length}.`,
    );
  }
  const artifactPath = artifacts[0]!;
  const checksumPath = `${artifactPath}.sha256`;
  const nativeSqlitePath = join(
    resolvedOutputDirectory,
    'win-unpacked',
    'resources',
    'app.asar.unpacked',
    'node_modules',
    'better-sqlite3',
    'prebuilds',
    'win32-x64.node',
  );
  const [checksum, artifact] = await Promise.all([
    readFile(checksumPath, 'utf8'),
    readFile(artifactPath),
  ]);
  const expectedChecksum = checksum.trim().split(/\s+/)[0]?.toLowerCase();
  const actualChecksum = createHash('sha256').update(artifact).digest('hex');
  if (expectedChecksum !== actualChecksum) {
    throw new Error(`Checksum inv\u00e1lido para ${basename(artifactPath)}.`);
  }
  await access(nativeSqlitePath);
  return { artifactPath, checksumPath, nativeSqlitePath };
}

async function main(): Promise<void> {
  const verification = await verifyDesktopPackage(process.argv[2] ?? 'release');
  process.stdout.write(
    `Pacote Windows verificado: ${verification.artifactPath}\n` +
      `SQLite nativo: ${verification.nativeSqlitePath}\n`,
  );
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  });
}
