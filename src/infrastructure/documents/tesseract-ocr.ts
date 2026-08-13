import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export const TESSERACT_OCR_EXTRACTOR_VERSION = 'tesseract-cli/v3';

export type OcrLimits = {
  maxPages: number;
  maxCpuTimeMs: number;
};

export type OcrRecognition = {
  plainText: string | null;
  textSha256: string | null;
  pageCount: number;
};

export interface OcrEngine {
  recognize(filePath: string, limits: OcrLimits): Promise<OcrRecognition>;
}

export type OcrCommandRunner = (
  command: string,
  arguments_: readonly string[],
  maxCpuTimeMs: number,
) => Promise<string>;

export class OcrLimitError extends Error {
  constructor(
    readonly code: 'page_limit' | 'cpu_time_limit',
    message: string,
  ) {
    super(message);
    this.name = 'OcrLimitError';
  }
}

/**
 * Local-only adapter. Tesseract does not accept PDFs as input, so each bounded
 * PDF page is rasterized by Poppler's local `pdftoppm` into a temporary PNM
 * image before it reaches Tesseract. Neither executable downloads input or
 * language data.
 */
export class TesseractOcrEngine implements OcrEngine {
  constructor(
    private readonly command = 'tesseract',
    private readonly language = 'por',
    private readonly rasterizerCommand = 'pdftoppm',
    private readonly commandRunner: OcrCommandRunner = runLocalCommand,
    private readonly now = () => Date.now(),
  ) {}

  async recognize(filePath: string, limits: OcrLimits): Promise<OcrRecognition> {
    validateLimits(limits);
    const pageCount = await countPdfPages(filePath);
    if (pageCount > limits.maxPages) {
      throw new OcrLimitError(
        'page_limit',
        `OCR não executado: PDF tem ${pageCount} páginas e o limite é ${limits.maxPages}.`,
      );
    }

    const deadline = this.now() + limits.maxCpuTimeMs;
    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'exam-finder-ocr-'));
    try {
      const pages: string[] = [];
      for (let page = 1; page <= pageCount; page += 1) {
        const imagePath = join(temporaryDirectory, `page-${page}.ppm`);
        await this.rasterizePage(filePath, page, temporaryDirectory, deadline);
        await access(imagePath);
        pages.push(
          normalizeText(
            await this.commandRunner(
              this.command,
              [imagePath, 'stdout', '--dpi', '200', '-l', this.language],
              this.remainingTime(deadline),
            ),
          ),
        );
      }
      const plainText = pages.filter((page) => page !== '').join('\n\n');
      return {
        plainText: plainText === '' ? null : plainText,
        textSha256: plainText === '' ? null : createHash('sha256').update(plainText).digest('hex'),
        pageCount,
      };
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  }

  private async rasterizePage(
    filePath: string,
    page: number,
    temporaryDirectory: string,
    deadline: number,
  ): Promise<void> {
    await this.commandRunner(
      this.rasterizerCommand,
      [
        '-f',
        String(page),
        '-l',
        String(page),
        '-r',
        '200',
        '-scale-to',
        '2400',
        filePath,
        join(temporaryDirectory, 'page'),
      ],
      this.remainingTime(deadline),
    );
  }

  private remainingTime(deadline: number): number {
    const remaining = deadline - this.now();
    if (remaining < 1) {
      throw new OcrLimitError('cpu_time_limit', 'OCR interrompido pelo orçamento de CPU.');
    }
    return remaining;
  }
}

function validateLimits(limits: OcrLimits): void {
  if (!Number.isInteger(limits.maxPages) || limits.maxPages < 1) {
    throw new Error('O limite de páginas do OCR deve ser um inteiro maior que zero.');
  }
  if (!Number.isInteger(limits.maxCpuTimeMs) || limits.maxCpuTimeMs < 1_000) {
    throw new Error('O orçamento de CPU do OCR deve ser de ao menos 1 segundo.');
  }
}

async function countPdfPages(filePath: string): Promise<number> {
  const data = new Uint8Array(await readFile(filePath));
  const task = getDocument({ data, isEvalSupported: false, useWorkerFetch: false });
  const document = await task.promise;
  try {
    return document.numPages;
  } finally {
    await document.destroy();
  }
}

function runLocalCommand(
  command: string,
  arguments_: readonly string[],
  maxCpuTimeMs: number,
): Promise<string> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, arguments_, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    let errors = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, maxCpuTimeMs);
    child.stdout.on('data', (chunk) => (output += String(chunk)));
    child.stderr.on('data', (chunk) => (errors += String(chunk)));
    child.on('error', (error) => {
      clearTimeout(timer);
      rejectRun(new Error(`Não foi possível iniciar o OCR local: ${error.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        rejectRun(new OcrLimitError('cpu_time_limit', 'OCR interrompido pelo orçamento de CPU.'));
      } else if (code !== 0) {
        rejectRun(new Error(`OCR local falhou (${code ?? 'sem código'}): ${errors.trim()}`));
      } else {
        resolveRun(output);
      }
    });
  });
}

function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}
