import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createServer as createSecureServer, globalAgent as httpsGlobalAgent } from 'node:https';
import type { lookup as nodeDnsLookup } from 'node:dns';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ManualPdfImportService } from '../src/application/import-manual-pdf.js';
import type { DocumentRepository } from '../src/domain/repositories.js';
import { requestPinned, SafePdfDownloader } from '../src/infrastructure/documents/safe-pdf.js';
import type { PdfSafetyError } from '../src/infrastructure/documents/safe-pdf.js';

const directories: string[] = [];
const require = createRequire(import.meta.url);
const dns = require('node:dns') as { lookup: typeof nodeDnsLookup };
const testCertificatePfx = Buffer.from(
  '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',
  'base64',
);
function temporaryDirectory() {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-pdf-'));
  directories.push(directory);
  return directory;
}

async function withServer(run: (baseUrl: string) => Promise<void>) {
  const server = createServer((request, response) => {
    if (request.url === '/robots.txt') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('User-agent: *\nAllow: /');
      return;
    }
    if (request.url === '/redirect') {
      response.writeHead(302, { location: '/one.pdf' });
      response.end();
      return;
    }
    if (request.url === '/to-pci') {
      response.writeHead(302, { location: 'https://www.pciconcursos.com.br/pdf/protegido.pdf' });
      response.end();
      return;
    }
    if (request.url === '/one.pdf') {
      response.writeHead(200, { 'content-type': 'application/pdf' });
      response.end('%PDF-1.7\nversão um');
      return;
    }
    if (request.url === '/two.pdf') {
      response.writeHead(200, { 'content-type': 'application/pdf' });
      response.end('%PDF-1.7\nversão dois');
      return;
    }
    if (request.url === '/html.pdf') {
      response.writeHead(200, { 'content-type': 'application/pdf' });
      response.end('<x>');
      return;
    }
    response.writeHead(200, { 'content-type': 'application/pdf' });
    response.end(`%PDF-${'x'.repeat(100)}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string')
    throw new Error('porta de teste indisponível');
  const baseUrl = `http://public.test:${address.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function localFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input.toString());
  return fetch(`http://127.0.0.1:${url.port}${url.pathname}`, init);
}

function robotsResponse() {
  return new Response('User-agent: *\nAllow: /', { headers: { 'content-type': 'text/plain' } });
}

function isRobotsRequest(input: string | URL | Request): boolean {
  return new URL(typeof input === 'string' ? input : input.toString()).pathname === '/robots.txt';
}

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

describe('SafePdfDownloader', () => {
  it('downloads through a redirect, deduplicates equal content, and preserves a revision', async () => {
    await withServer(async (baseUrl) => {
      const directory = temporaryDirectory();
      const downloader = new SafePdfDownloader({
        dataDirectory: directory,
        fetchFn: localFetch,
        resolveHostname: async () => ['8.8.8.8'],
      });

      const first = await downloader.download('notice-001', `${baseUrl}/redirect`);
      const duplicate = await downloader.download('notice-001', `${baseUrl}/one.pdf`);
      const revision = await downloader.download('notice-001', `${baseUrl}/two.pdf`);

      expect(duplicate.contentSha256).toBe(first.contentSha256);
      expect(revision.contentSha256).not.toBe(first.contentSha256);
      expect(readdirSync(join(directory, 'documents', 'notice-001'))).toHaveLength(2);
    });
  });

  it('rejects HTML disguised as PDF, excessive files, and private hosts', async () => {
    await withServer(async (baseUrl) => {
      const downloader = new SafePdfDownloader({
        dataDirectory: temporaryDirectory(),
        fetchFn: localFetch,
        resolveHostname: async () => ['8.8.8.8'],
        maxBytes: 20,
      });

      await expect(
        downloader.download('notice-001', `${baseUrl}/html.pdf`),
      ).rejects.toMatchObject<PdfSafetyError>({
        code: 'invalid_pdf_signature',
      });
      await expect(
        downloader.download('notice-001', `${baseUrl}/large.pdf`),
      ).rejects.toMatchObject<PdfSafetyError>({
        code: 'file_too_large',
      });
      await expect(
        downloader.download('notice-001', 'http://127.0.0.1/private.pdf'),
      ).rejects.toMatchObject<PdfSafetyError>({
        code: 'private_host',
      });
      await expect(
        downloader.download('notice-001', 'https://www.pciconcursos.com.br/pdf/protegido.pdf'),
      ).rejects.toMatchObject<PdfSafetyError>({ code: 'pci_protected_host' });
    });
  });

  it('rejects a redirect from an external URL to PCI before requesting its destination', async () => {
    await withServer(async (baseUrl) => {
      const requestedUrls: string[] = [];
      const downloader = new SafePdfDownloader({
        dataDirectory: temporaryDirectory(),
        resolveHostname: async () => ['8.8.8.8'],
        fetchFn: async (input, init) => {
          requestedUrls.push(String(input));
          return localFetch(input, init);
        },
      });

      await expect(
        downloader.download('notice-001', `${baseUrl}/to-pci`),
      ).rejects.toMatchObject<PdfSafetyError>({
        code: 'pci_protected_host',
      });
      expect(requestedUrls).toEqual([`${baseUrl}/robots.txt`, `${baseUrl}/to-pci`]);
    });
  });

  it('rejects non-public IPv6 literals before DNS resolution or a request', async () => {
    const blockedAddresses = [
      '::1',
      '::',
      'fc00::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
    ];

    for (const address of blockedAddresses) {
      let dnsCalls = 0;
      let requestCalls = 0;
      const downloader = new SafePdfDownloader({
        dataDirectory: temporaryDirectory(),
        resolveHostname: async () => {
          dnsCalls += 1;
          return ['2001:4860:4860::8888'];
        },
        fetchFn: async () => {
          requestCalls += 1;
          return new Response('%PDF-1.7', { headers: { 'content-type': 'application/pdf' } });
        },
      });

      await expect(
        downloader.download('notice-001', `https://[${address}]/edital.pdf`),
      ).rejects.toMatchObject<PdfSafetyError>({ code: 'private_host' });
      expect(dnsCalls).toBe(0);
      expect(requestCalls).toBe(0);
    }
  });

  it('rejects non-public IPv6 results returned by DNS before a request', async () => {
    const blockedAddresses = [
      '::1',
      '::',
      'fc00::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
    ];

    for (const address of blockedAddresses) {
      let requestCalls = 0;
      const downloader = new SafePdfDownloader({
        dataDirectory: temporaryDirectory(),
        resolveHostname: async () => [address],
        fetchFn: async () => {
          requestCalls += 1;
          return new Response('%PDF-1.7', { headers: { 'content-type': 'application/pdf' } });
        },
      });

      await expect(
        downloader.download('notice-001', 'https://documento.externo.example/edital.pdf'),
      ).rejects.toMatchObject<PdfSafetyError>({ code: 'private_host' });
      expect(requestCalls).toBe(0);
    }
  });

  it('permits IPv6 global in URL literals and DNS results', async () => {
    let requestCalls = 0;
    const downloader = new SafePdfDownloader({
      dataDirectory: temporaryDirectory(),
      resolveHostname: async () => ['2001:4860:4860::8888'],
      fetchFn: async (input) => {
        if (isRobotsRequest(input)) return robotsResponse();
        requestCalls += 1;
        return new Response('%PDF-1.7\nconteúdo global', {
          headers: { 'content-type': 'application/pdf' },
        });
      },
    });

    await downloader.download('notice-001', 'https://[2001:4860:4860::8888]/edital.pdf');
    await downloader.download('notice-002', 'https://documento.externo.example/edital.pdf');

    expect(requestCalls).toBe(2);
  });

  it('uses the validated DNS address for the HTTP connection instead of resolving again', async () => {
    const requested: Array<{ host: string; address: string }> = [];
    let resolutionCalls = 0;
    const downloader = new SafePdfDownloader({
      dataDirectory: temporaryDirectory(),
      resolveHostname: async () => {
        resolutionCalls += 1;
        return ['8.8.8.8'];
      },
      requestFn: async (url, address) => {
        if (url.pathname === '/robots.txt') return robotsResponse();
        requested.push({ host: url.hostname, address });
        return new Response('%PDF-1.7\nfixado', {
          headers: { 'content-type': 'application/pdf' },
        });
      },
    });

    await downloader.download('notice-001', 'https://documento.externo.example/edital.pdf');

    expect(resolutionCalls).toBe(2);
    expect(requested).toEqual([{ host: 'documento.externo.example', address: '8.8.8.8' }]);
  });

  it('uses the native pinned transport without another DNS lookup and preserves Host and TLS SNI', async () => {
    let httpHost: string | undefined;
    let httpConnectionAddress: string | undefined;
    const httpServer = createServer((request, response) => {
      httpHost = request.headers.host;
      httpConnectionAddress = request.socket.localAddress;
      response.writeHead(200, { 'content-type': 'application/pdf' });
      response.end('%PDF-http');
    });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const httpAddress = httpServer.address();
    if (httpAddress === null || typeof httpAddress === 'string') {
      throw new Error('porta HTTP de teste indisponível');
    }

    let httpsHost: string | undefined;
    let httpsConnectionAddress: string | undefined;
    let servername: string | undefined;
    const httpsServer = createSecureServer(
      { pfx: testCertificatePfx, passphrase: 'test-password' },
      (request, response) => {
        httpsHost = request.headers.host;
        httpsConnectionAddress = request.socket.localAddress;
        response.writeHead(200, { 'content-type': 'application/pdf' });
        response.end('%PDF-https');
      },
    );
    httpsServer.on('secureConnection', (socket) => {
      servername = socket.servername;
    });
    await new Promise<void>((resolve) => httpsServer.listen(0, '127.0.0.1', resolve));
    const httpsAddress = httpsServer.address();
    if (httpsAddress === null || typeof httpsAddress === 'string') {
      throw new Error('porta HTTPS de teste indisponível');
    }

    const originalLookup = dns.lookup;
    let defaultLookupCalls = 0;
    dns.lookup = (() => {
      defaultLookupCalls += 1;
      throw new Error('A resolução DNS padrão não deveria ser usada.');
    }) as typeof dns.lookup;
    const originalRejectUnauthorized = httpsGlobalAgent.options.rejectUnauthorized;
    httpsGlobalAgent.options.rejectUnauthorized = false;
    try {
      const httpResponse = await requestPinned(
        new URL(`http://documento.externo.example:${httpAddress.port}/edital.pdf`),
        '127.0.0.1',
        { redirect: 'manual' },
      );
      const httpsResponse = await requestPinned(
        new URL(`https://documento.externo.example:${httpsAddress.port}/edital.pdf`),
        '127.0.0.1',
        { redirect: 'manual' },
      );

      expect(await httpResponse.text()).toBe('%PDF-http');
      expect(await httpsResponse.text()).toBe('%PDF-https');
      expect(httpConnectionAddress).toBe('127.0.0.1');
      expect(httpHost).toBe(`documento.externo.example:${httpAddress.port}`);
      expect(httpsConnectionAddress).toBe('127.0.0.1');
      expect(httpsHost).toBe(`documento.externo.example:${httpsAddress.port}`);
      expect(servername).toBe('documento.externo.example');
      expect(defaultLookupCalls).toBe(0);
    } finally {
      dns.lookup = originalLookup;
      httpsGlobalAgent.options.rejectUnauthorized = originalRejectUnauthorized;
      await Promise.all([
        new Promise<void>((resolve, reject) =>
          httpServer.close((error) => (error ? reject(error) : resolve())),
        ),
        new Promise<void>((resolve, reject) =>
          httpsServer.close((error) => (error ? reject(error) : resolve())),
        ),
      ]);
    }
  });

  it('limits the official page stream even without Content-Length', async () => {
    const downloader = new SafePdfDownloader({
      dataDirectory: temporaryDirectory(),
      maxOfficialPageBytes: 10,
      resolveHostname: async () => ['8.8.8.8'],
      fetchFn: async (input) =>
        isRobotsRequest(input)
          ? robotsResponse()
          : new Response('x'.repeat(1024 * 1024), {
              headers: { 'content-type': 'text/html' },
            }),
    });

    await expect(
      downloader.fetchOfficialPage('https://official.example.org/concurso'),
    ).rejects.toMatchObject<PdfSafetyError>({ code: 'official_page_too_large' });
  });

  it('rejects an official page from an oversized Content-Length before reading its body', async () => {
    const downloader = new SafePdfDownloader({
      dataDirectory: temporaryDirectory(),
      maxOfficialPageBytes: 10,
      resolveHostname: async () => ['8.8.8.8'],
      fetchFn: async (input) =>
        isRobotsRequest(input)
          ? robotsResponse()
          : new Response('small', {
              headers: { 'content-type': 'text/html', 'content-length': '1048576' },
            }),
    });

    await expect(
      downloader.fetchOfficialPage('https://official.example.org/concurso'),
    ).rejects.toMatchObject<PdfSafetyError>({ code: 'official_page_too_large' });
  });
});

describe('ManualPdfImportService', () => {
  it('records manual provenance and validates local PDFs', async () => {
    const directory = temporaryDirectory();
    const pdfPath = join(directory, 'usuario.pdf');
    const revisionPath = join(directory, 'usuario-revisado.pdf');
    const htmlPath = join(directory, 'nao-pdf.html');
    const largePath = join(directory, 'grande.pdf');
    writeFileSync(pdfPath, '%PDF-1.7\nmanual');
    writeFileSync(revisionPath, '%PDF-1.7\nmanual revisado');
    writeFileSync(htmlPath, '<html></html>');
    writeFileSync(largePath, `%PDF-${'x'.repeat(200)}`);
    const savedHashes = new Set<string>();
    const repository: DocumentRepository = {
      save: (document) => {
        if (document.contentSha256 !== null) {
          const inserted = !savedHashes.has(document.contentSha256);
          savedHashes.add(document.contentSha256);
          return { id: document.contentSha256, inserted, transitioned: false };
        }
        return { id: `failed-${document.failureCode}`, inserted: true, transitioned: false };
      },
      listByNoticeId: () => [],
      listRetryable: () => [],
      updateRetryAttempt: () => undefined,
    };
    const service = new ManualPdfImportService(
      repository,
      new SafePdfDownloader({ dataDirectory: join(directory, 'data'), maxBytes: 100 }),
      () => new Date('2026-08-11T00:00:00.000Z'),
    );

    const success = await service.import('notice-001', pdfPath, 'Edital enviado', 'edital');
    const duplicate = await service.import('notice-001', pdfPath, 'Edital enviado', 'edital');
    const revision = await service.import('notice-001', revisionPath, 'Edital revisado', 'edital');
    const failed = await service.import('notice-001', htmlPath, 'Arquivo inválido', 'edital');
    const large = await service.import('notice-001', largePath, 'Arquivo grande', 'edital');

    expect(success.inserted).toBe(true);
    expect(duplicate.inserted).toBe(false);
    expect(revision.inserted).toBe(true);
    expect(failed.id).toBe('failed-invalid_pdf_signature');
    expect(large.id).toBe('failed-file_too_large');
  });
});
