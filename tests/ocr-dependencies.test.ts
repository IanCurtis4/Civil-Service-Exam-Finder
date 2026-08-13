import { describe, expect, it } from 'vitest';

import { inspectOcrDependencies } from '../src/infrastructure/documents/ocr-dependencies.js';

describe('OCR dependency inspection', () => {
  it('explains missing optional tools without blocking the application', async () => {
    const status = await inspectOcrDependencies(async (command) => command === 'pdftoppm');

    expect(status).toEqual({
      available: false,
      dependencies: [
        { command: 'pdftoppm', available: true },
        { command: 'tesseract', available: false },
      ],
      message:
        'OCR local indisponível: instale tesseract para processar PDFs digitalizados. O restante do aplicativo continua disponível.',
    });
  });

  it('reports OCR availability only when both local dependencies are found', async () => {
    await expect(inspectOcrDependencies(async () => true)).resolves.toMatchObject({
      available: true,
      message: 'OCR local disponível: Poppler e Tesseract foram encontrados.',
    });
  });
});
