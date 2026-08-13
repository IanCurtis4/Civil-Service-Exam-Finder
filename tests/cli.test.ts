import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const cliPath = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

describe('exam-finder CLI', () => {
  it('shows help', () => {
    const output = execFileSync(process.execPath, ['--import', 'tsx', cliPath, '--help'], {
      encoding: 'utf8',
      timeout: 15_000,
    });

    expect(output).toContain('Usage: exam-finder');
    expect(output).toContain('config');
    expect(output).toContain('seed');
    expect(output).toContain('pilot');
    expect(output).toContain('target');
    expect(output).toContain('sync');
    expect(output).toContain('retry-documents');
    expect(output).toContain('extract-text');
    expect(output).toContain('import-dou');
    expect(output).toContain('metrics');
    expect(output).toContain('ocr');
    expect(output).toContain('classify-tags');
    expect(output).toContain('reprocess-tags');
    expect(output).toContain('profile');
    expect(output).toContain('cache');
    expect(output).toContain('list');
    expect(output).toContain('show');
  }, 20_000);

  it('exposes explicit approval and authorized seed synchronization commands', () => {
    const output = execFileSync(process.execPath, ['--import', 'tsx', cliPath, 'seed', '--help'], {
      encoding: 'utf8',
      timeout: 15_000,
    });

    expect(output).toContain('approve [options] <id> <profile>');
    expect(output).toContain('sync [options] <profile>');
    expect(output).toContain('baixa candidato matched');
  }, 20_000);
});
