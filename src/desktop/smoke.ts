import { spawn } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { DESKTOP_PRODUCT_NAME } from './paths.js';

export type DesktopSmokeResult = {
  userDataDirectory: string;
  databasePath: string;
};

export async function smokeDesktopArtifact(artifactPath: string): Promise<DesktopSmokeResult> {
  const resolvedArtifactPath = resolve(artifactPath);
  const localAppData = await mkdtemp(join(tmpdir(), 'exam-finder-desktop-smoke-'));
  const userDataDirectory = join(localAppData, DESKTOP_PRODUCT_NAME);
  const databasePath = join(userDataDirectory, 'exam-finder.sqlite');
  try {
    await runSmokeArtifact(resolvedArtifactPath, localAppData);
    await access(databasePath);
    return { userDataDirectory, databasePath };
  } finally {
    await rm(localAppData, { recursive: true, force: true });
  }
}

function runSmokeArtifact(artifactPath: string, localAppData: string): Promise<void> {
  return new Promise((resolveRun, rejectRun) => {
    const windowsDirectory = process.env.SystemRoot ?? 'C:\\Windows';
    const child = spawn(artifactPath, ['--desktop-smoke'], {
      cwd: dirname(artifactPath),
      windowsHide: true,
      env: {
        ...process.env,
        LOCALAPPDATA: localAppData,
        PATH: `${join(windowsDirectory, 'System32')};${windowsDirectory}`,
      },
      stdio: 'ignore',
    });
    const timer = setTimeout(() => {
      child.kill();
      rejectRun(new Error('O smoke do executável Windows excedeu 30 segundos.'));
    }, 30_000);
    child.once('error', (error) => {
      clearTimeout(timer);
      rejectRun(error);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolveRun();
      else
        rejectRun(new Error(`O executável Windows encerrou com código ${code ?? 'desconhecido'}.`));
    });
  });
}

async function main(): Promise<void> {
  const artifactPath = process.argv[2];
  if (artifactPath === undefined) {
    throw new Error('Informe o caminho para o executável Windows descompactado ou portátil.');
  }
  const result = await smokeDesktopArtifact(artifactPath);
  process.stdout.write(`Smoke concluído: SQLite criado em ${result.databasePath}\n`);
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  });
}
