import { lstatSync, readdirSync, rmSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export type PruneRawCacheResult = {
  mode: 'preview' | 'applied';
  olderThanDays: number;
  cutoffAt: string;
  candidateCount: number;
  candidateBytes: number;
  removedCount: number;
  removedBytes: number;
  paths: string[];
};

type CacheFile = { path: string; size: number };

export class PruneRawCacheService {
  private readonly rawDirectory: string;

  constructor(
    dataDirectory: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    const resolvedDataDirectory = resolve(dataDirectory);
    this.rawDirectory = resolve(resolvedDataDirectory, 'raw');
    const relativeRawDirectory = relative(resolvedDataDirectory, this.rawDirectory);
    if (relativeRawDirectory === '..' || relativeRawDirectory.startsWith('..\\')) {
      throw new Error('O diretório de cache está fora do diretório de dados.');
    }
  }

  prune(olderThanDays: number, apply = false): PruneRawCacheResult {
    if (!Number.isInteger(olderThanDays) || olderThanDays < 1) {
      throw new Error('A retenção deve ser um número inteiro de dias maior que zero.');
    }
    const cutoff = new Date(this.now().valueOf() - olderThanDays * 24 * 60 * 60 * 1000);
    const candidates = this.listCandidates(cutoff);
    const candidateBytes = candidates.reduce((total, file) => total + file.size, 0);
    if (apply) {
      for (const file of candidates) {
        rmSync(file.path, { force: true });
      }
    }
    return {
      mode: apply ? 'applied' : 'preview',
      olderThanDays,
      cutoffAt: cutoff.toISOString(),
      candidateCount: candidates.length,
      candidateBytes,
      removedCount: apply ? candidates.length : 0,
      removedBytes: apply ? candidateBytes : 0,
      paths: candidates.map((file) => relative(this.rawDirectory, file.path).replace(/\\/g, '/')),
    };
  }

  private listCandidates(cutoff: Date): CacheFile[] {
    try {
      if (!lstatSync(this.rawDirectory).isDirectory()) return [];
    } catch {
      return [];
    }
    const files: CacheFile[] = [];
    const visit = (directory: string) => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
          visit(path);
          continue;
        }
        if (!entry.isFile() || entry.isSymbolicLink()) continue;
        const details = lstatSync(path);
        if (details.mtime < cutoff) files.push({ path, size: details.size });
      }
    };
    visit(this.rawDirectory);
    return files.sort((left, right) => left.path.localeCompare(right.path));
  }
}
