import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';

import type { ArchivedHtml } from '../../domain/article.js';

function assertNoticeId(value: string): void {
  if (!/^[a-zA-Z0-9-]+$/.test(value)) {
    throw new Error(
      'O identificador local do concurso contém caracteres inválidos para arquivamento.',
    );
  }
}

export class RawArticleArchive {
  private readonly dataDirectory: string;

  constructor(dataDirectory: string) {
    this.dataDirectory = resolve(dataDirectory);
  }

  archive(noticeId: string, html: string): ArchivedHtml {
    assertNoticeId(noticeId);
    const content = Buffer.from(html, 'utf8');
    const contentSha256 = createHash('sha256').update(content).digest('hex');
    const relativePath = posix.join('raw', noticeId, `${contentSha256}.html`);
    const finalPath = join(this.dataDirectory, ...relativePath.split('/'));
    const directory = join(this.dataDirectory, 'raw', noticeId);
    mkdirSync(directory, { recursive: true });

    if (!existsSync(finalPath)) {
      const temporaryPath = join(directory, `.${contentSha256}.${randomUUID()}.tmp`);
      writeFileSync(temporaryPath, content, { flag: 'wx' });
      try {
        renameSync(temporaryPath, finalPath);
      } catch (error) {
        rmSync(temporaryPath, { force: true });
        if (!existsSync(finalPath)) {
          throw error;
        }
      }
    }

    return { contentSha256, relativePath };
  }
}
