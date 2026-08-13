import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';

function assertSourceId(value: string): void {
  if (!/^[a-zA-Z0-9-]+$/.test(value)) {
    throw new Error('O identificador da fonte contém caracteres inválidos para arquivamento.');
  }
}

export class RawSyncPayloadArchive {
  private readonly dataDirectory: string;

  constructor(dataDirectory: string) {
    this.dataDirectory = resolve(dataDirectory);
  }

  archive(sourceId: string, payload: unknown): string {
    assertSourceId(sourceId);
    const serialized = JSON.stringify(payload);
    if (serialized === undefined) {
      throw new Error('O payload de sincronização não pode ser serializado como JSON.');
    }

    const content = Buffer.from(`${serialized}\n`, 'utf8');
    const contentSha256 = createHash('sha256').update(content).digest('hex');
    const relativePath = posix.join('raw', 'sync', sourceId, `${contentSha256}.json`);
    const directory = join(this.dataDirectory, 'raw', 'sync', sourceId);
    const finalPath = join(this.dataDirectory, ...relativePath.split('/'));
    mkdirSync(directory, { recursive: true });

    if (!existsSync(finalPath)) {
      const temporaryPath = join(directory, `.${contentSha256}.${randomUUID()}.tmp`);
      writeFileSync(temporaryPath, content, { flag: 'wx' });
      try {
        renameSync(temporaryPath, finalPath);
      } catch (error) {
        rmSync(temporaryPath, { force: true });
        if (!existsSync(finalPath)) throw error;
      }
    }

    return relativePath;
  }
}
