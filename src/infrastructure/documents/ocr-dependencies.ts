import { spawn } from 'node:child_process';

export type OcrDependency = {
  command: 'pdftoppm' | 'tesseract';
  available: boolean;
};

export type OcrDependencyStatus = {
  available: boolean;
  dependencies: OcrDependency[];
  message: string;
};

export type OcrDependencyProbe = (command: OcrDependency['command']) => Promise<boolean>;

export async function inspectOcrDependencies(
  probe: OcrDependencyProbe = probeOcrDependency,
): Promise<OcrDependencyStatus> {
  const dependencies = await Promise.all(
    (['pdftoppm', 'tesseract'] as const).map(async (command) => ({
      command,
      available: await probe(command),
    })),
  );
  const unavailable = dependencies
    .filter((dependency) => !dependency.available)
    .map((item) => item.command);
  return unavailable.length === 0
    ? {
        available: true,
        dependencies,
        message: 'OCR local disponível: Poppler e Tesseract foram encontrados.',
      }
    : {
        available: false,
        dependencies,
        message: `OCR local indisponível: instale ${unavailable.join(' e ')} para processar PDFs digitalizados. O restante do aplicativo continua disponível.`,
      };
}

function probeOcrDependency(command: OcrDependency['command']): Promise<boolean> {
  return new Promise((resolveProbe) => {
    const child = spawn(command, command === 'pdftoppm' ? ['-v'] : ['--version'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      child.kill();
      resolveProbe(false);
    }, 3_000);
    child.once('error', () => {
      clearTimeout(timer);
      resolveProbe(false);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      resolveProbe(code === 0);
    });
  });
}
