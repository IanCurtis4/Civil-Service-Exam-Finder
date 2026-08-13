import { mkdtempSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { afterEach, describe, expect, it } from 'vitest';

import { startLocalWebServer } from '../src/web-server.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import {
  SqliteCatalogRepository,
  SqliteInterestProfileRepository,
} from '../src/infrastructure/sqlite/repositories.js';

const directories: string[] = [];
function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'exam-finder-web-'));
  directories.push(directory);
  return directory;
}
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

describe('local web server', () => {
  it('serves the dashboard and catalog DTOs without exposing repository fields', async () => {
    const directory = temporaryDirectory();
    const databasePath = join(directory, 'catalog.sqlite');
    const connection = openDatabase(databasePath);
    let server: Awaited<ReturnType<typeof startLocalWebServer>> | undefined;
    try {
      runMigrations(connection);
      const catalog = new SqliteCatalogRepository(connection);
      catalog.upsertSource({
        id: 'pci',
        name: 'PCI',
        baseUrl: 'https://www.pciconcursos.com.br/',
        createdAt: '2026-08-12T00:00:00.000Z',
      });
      const noticeId = catalog.upsertNotice({
        sourceId: 'pci',
        externalId: 'web-001',
        organization: 'Prefeitura',
        title: 'Analista',
        summary: null,
        educationLevel: null,
        vacanciesSalaryRaw: null,
        region: null,
        uf: 'SP',
        registrationStart: null,
        registrationEnd: null,
        sourceOpenFlag: null,
        registrationStatus: 'unknown',
        sourceArticleUrl: 'https://example.test/article',
        officialUrl: null,
        sourceUpdatedAt: null,
        firstSeenAt: '2026-08-12T00:00:00.000Z',
        lastSeenAt: '2026-08-12T00:00:00.000Z',
        rawJson: '{}',
        positions: [],
      });
      server = await startLocalWebServer({ dataDir: directory, databasePath }, 0);
      const pageResponse = await fetch(server.url);
      const policy = pageResponse.headers.get('content-security-policy');
      expect(policy).toMatch(
        /^default-src 'self'; base-uri 'none'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; script-src 'nonce-[A-Za-z0-9+/=]+'; style-src 'nonce-[A-Za-z0-9+/=]+'$/,
      );
      expect(policy).not.toContain('unsafe-inline');
      expect(pageResponse.headers.get('x-content-type-options')).toBe('nosniff');
      const page = await pageResponse.text();
      const nonce = /script nonce="([A-Za-z0-9+/=]+)"/.exec(page)?.[1];
      expect(nonce).toBeDefined();
      expect(page).toContain(`<style nonce="${nonce}">`);
      expect(policy).toContain(`'nonce-${nonce}'`);
      expect(page).toContain('Concursos públicos');
      expect(page).toContain('<progress aria-label="Operação em andamento"></progress>');
      expect(page).not.toContain('value="40"');
      expect(page).not.toContain('innerHTML');
      expect(page).toContain('id="seedEditor"');
      expect(page).toContain('Editor guiado de sementes');
      expect(page).toContain('Testar sem salvar');
      expect(page).toContain('Histórico e rollback');
      expect(page).toContain('Registrar autorização');
      expect(page).toContain('id="ocrStatus"');
      expect(page).toContain('loadOcrStatus');
      expect(page).toContain("box.textContent=status.available?'OCR disponível.'");
      expect(page).not.toContain('addText(box,status.message)');
      expect(page).toContain('const safeUrl=v=>');
      await expect(
        fetch(`${server.url}/api/system/dependencies`).then((response) => response.json()),
      ).resolves.toEqual(
        expect.objectContaining({
          available: expect.any(Boolean),
          dependencies: expect.arrayContaining([
            expect.objectContaining({ command: 'pdftoppm', available: expect.any(Boolean) }),
            expect.objectContaining({ command: 'tesseract', available: expect.any(Boolean) }),
          ]),
          message: expect.any(String),
        }),
      );
      const notices = (await fetch(`${server.url}/api/notices?uf=SP`).then((response) =>
        response.json(),
      )) as Array<{ id: string }>;
      expect(notices).toEqual([expect.objectContaining({ id: noticeId })]);
      await expect(fetch(`${server.url}/api/notices?uf=INVALID`)).resolves.toMatchObject({
        status: 400,
      });
      await expect(executeFilterErrorScript(page)).resolves.toEqual({
        summary: 'UF deve conter exatamente duas letras, como SP.',
        table: 'UF deve conter exatamente duas letras, como SP.',
      });
      const detail = (await fetch(`${server.url}/api/notices/${noticeId}`).then((response) =>
        response.json(),
      )) as { documents: unknown[] };
      expect(detail.documents).toEqual([]);
    } finally {
      await server?.close();
      connection.close();
    }
  });

  it('previews, diagnoses, versions and restores seeds through same-origin editor routes', async () => {
    const directory = temporaryDirectory();
    const server = await startLocalWebServer(
      { dataDir: directory, databasePath: join(directory, 'catalog.sqlite') },
      0,
    );
    const manualSeed = {
      version: 'seed/v1',
      id: 'web-manual-seed',
      name: 'Edital manual inicial',
      type: 'manual',
      items: [
        {
          title: 'Edital de teste',
          url: 'https://example.test/edital',
          documentUrls: ['https://example.test/edital.pdf'],
        },
      ],
    };
    try {
      const preview = await editorRequest(server.url, '/api/seeds/preview', manualSeed);
      expect(preview).toMatchObject({
        status: 200,
        body: {
          preview: {
            dryRun: true,
            candidates: [expect.objectContaining({ title: 'Edital de teste' })],
          },
          diagnostics: [expect.objectContaining({ code: 'preview_ready' })],
        },
      });
      await expect(
        fetch(`${server.url}/api/seeds`).then((response) => response.json()),
      ).resolves.toEqual([]);

      const invalidSelector = {
        version: 'seed/v1',
        id: 'broken-selector',
        name: 'Seletores quebrados',
        type: 'listing_page',
        startUrl: 'https://example.test/list',
        allowedHosts: ['example.test'],
        selectors: { item: '.item', title: '[', detailLink: 'a' },
        includePatterns: [],
        excludePatterns: [],
        maxPages: 1,
        maxDepth: 0,
        minIntervalMs: 0,
        concurrency: 1,
        maxResponseBytes: 1024,
      };
      await expect(
        editorRequest(server.url, '/api/seeds/validate', invalidSelector),
      ).resolves.toMatchObject({
        status: 400,
        body: { diagnostic: { code: 'selector_invalid' } },
      });
      await expect(
        editorRequest(server.url, '/api/seeds/validate', {
          ...invalidSelector,
          id: 'outside-allowlist',
          selectors: { item: '.item', title: 'a', detailLink: 'a' },
          allowedHosts: ['other.example.test'],
        }),
      ).resolves.toMatchObject({
        status: 400,
        body: { diagnostic: { code: 'host_not_allowed' } },
      });

      await expect(editorRequest(server.url, '/api/seeds', manualSeed)).resolves.toMatchObject({
        status: 201,
        body: { definition: { id: 'web-manual-seed' } },
      });
      await editorRequest(server.url, '/api/seeds', {
        ...manualSeed,
        name: 'Edital manual revisado',
      });
      const history = await fetch(`${server.url}/api/seeds/web-manual-seed/history`).then(
        (response) => response.json(),
      );
      expect(history.map((version: { versionNumber: number }) => version.versionNumber)).toEqual([
        2, 1,
      ]);

      await expect(
        editorRequest(server.url, '/api/seeds/web-manual-seed/rollback', { versionNumber: 1 }),
      ).resolves.toMatchObject({
        status: 200,
        body: { definition: { name: 'Edital manual inicial' } },
      });
    } finally {
      await server.close();
    }
  });

  it('shows and executes the authorized seed sync route without downloading an ineligible manual candidate', async () => {
    const directory = temporaryDirectory();
    const databasePath = join(directory, 'catalog.sqlite');
    const connection = openDatabase(databasePath);
    let server: Awaited<ReturnType<typeof startLocalWebServer>> | undefined;
    try {
      runMigrations(connection);
      new SqliteInterestProfileRepository(connection).save(
        {
          name: 'Perfil web',
          criteria: { ufs: [], education: null, terms: ['edital'] },
        },
        '2026-08-13T12:00:00.000Z',
      );
      connection.close();
      server = await startLocalWebServer({ dataDir: directory, databasePath }, 0);
      const page = await fetch(server.url).then((response) => response.text());
      expect(page).toContain('id="seedSync"');
      expect(page).toContain('Execução autorizada');
      expect(page).toContain('apenas em prévia');
      expect(page).toContain('bloqueada por robots.txt');

      const manualSeed = {
        version: 'seed/v1',
        id: 'web-authorized-sync',
        name: 'Semente web autorizada',
        type: 'manual',
        items: [{ title: 'Edital sem documento associado', url: 'https://example.test/chamada' }],
      };
      await expect(editorRequest(server.url, '/api/seeds', manualSeed)).resolves.toMatchObject({
        status: 201,
      });
      await expect(
        localJsonRequest(server.url, '/api/seeds/web-authorized-sync/automation-approval', {
          profileName: 'Perfil web',
          confirmation: 'HABILITAR',
        }),
      ).resolves.toMatchObject({ status: 200 });
      await expect(
        fetch(
          `${server.url}/api/seeds/web-authorized-sync/automation-status?profileName=Perfil%20web`,
        ).then((response) => response.json()),
      ).resolves.toEqual({ authorized: true });
      await expect(
        localJsonRequest(server.url, '/api/seeds/sync', { profileName: 'Perfil web' }),
      ).resolves.toMatchObject({
        status: 200,
        body: {
          status: 'succeeded',
          counters: { candidateCount: 1, downloadedCount: 0 },
          candidates: [expect.objectContaining({ lastExecutionOutcome: 'not_downloaded' })],
        },
      });
    } finally {
      await server?.close();
      if (connection.open) connection.close();
    }
  });

  it('rejects an unexpected Host and cross-origin mutation requests', async () => {
    const directory = temporaryDirectory();
    const server = await startLocalWebServer(
      {
        dataDir: directory,
        databasePath: join(directory, 'catalog.sqlite'),
      },
      0,
    );
    try {
      await expect(
        requestLocal(server.url, '/', { Host: 'attacker.example' }),
      ).resolves.toMatchObject({
        status: 421,
        body: expect.objectContaining({ error: 'Host local inválido.' }),
      });
      await expect(
        requestLocal(
          server.url,
          '/api/actions/retry',
          { 'Content-Type': 'application/json' },
          'POST',
        ),
      ).resolves.toMatchObject({
        status: 400,
        body: expect.objectContaining({ error: 'Origem da requisição local não permitida.' }),
      });
      await expect(
        requestLocal(
          server.url,
          '/api/actions/retry',
          {
            Origin: 'https://attacker.example',
            'Content-Type': 'application/json',
          },
          'POST',
        ),
      ).resolves.toMatchObject({
        status: 400,
        body: expect.objectContaining({ error: 'Origem da requisição local não permitida.' }),
      });
    } finally {
      await server.close();
    }
  });
});

async function editorRequest(
  baseUrl: string,
  path: string,
  definitionOrBody: unknown,
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(new URL(path, baseUrl), {
    method: 'POST',
    headers: { Origin: baseUrl, 'content-type': 'application/json' },
    body: JSON.stringify(
      path.endsWith('/rollback') ? definitionOrBody : { definition: definitionOrBody },
    ),
  });
  return { status: response.status, body: (await response.json()) as unknown };
}

async function localJsonRequest(
  baseUrl: string,
  path: string,
  body: Record<string, unknown>,
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(new URL(path, baseUrl), {
    method: 'POST',
    headers: { Origin: baseUrl, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as unknown };
}

async function executeFilterErrorScript(page: string): Promise<{ summary: string; table: string }> {
  const script = /<script nonce="[A-Za-z0-9+/=]+">([\s\S]+)<\/script>/.exec(page)?.[1];
  if (script === undefined) throw new Error('Script da interface não encontrado.');
  const elements = new Map<string, FakeElement>();
  for (const id of [
    'q',
    'uf',
    'open',
    'pdf',
    'summary',
    'rows',
    'apply',
    'sync',
    'retry',
    'progress',
    'progressText',
    'detail',
  ]) {
    elements.set(id, new FakeElement());
  }
  elements.get('uf')!.value = 'INVALID';
  const context = {
    URL,
    URLSearchParams,
    alert: () => undefined,
    document: {
      createElement: () => new FakeElement(),
      createTextNode: (text: string) => ({ textContent: text }),
      getElementById: (id: string) => elements.get(id)!,
    },
    fetch: async () => ({
      ok: false,
      json: async () => ({ error: 'UF deve conter exatamente duas letras, como SP.' }),
    }),
  };
  runInNewContext(script, context);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  const firstCell = elements.get('rows')!.children[0]?.children[0];
  return {
    summary: elements.get('summary')!.textContent,
    table: firstCell?.children[0]?.textContent ?? '',
  };
}

class FakeElement {
  value = '';
  checked = false;
  textContent = '';
  className = '';
  classList = '';
  colSpan = 1;
  onclick: (() => unknown) | null = null;
  children: FakeElement[] = [];

  append(...items: Array<FakeElement | { textContent: string }>): void {
    for (const item of items) this.children.push(item as FakeElement);
  }

  replaceChildren(...items: FakeElement[]): void {
    this.children = items;
  }
}

function requestLocal(
  baseUrl: string,
  path: string,
  headers: Record<string, string>,
  method = 'GET',
): Promise<{ status: number; body: unknown }> {
  const url = new URL(path, baseUrl);
  return new Promise((resolveRequest, rejectRequest) => {
    const request = httpRequest(url, { method, headers }, (response) => {
      let raw = '';
      response.on('data', (chunk) => (raw += String(chunk)));
      response.on('end', () =>
        resolveRequest({ status: response.statusCode ?? 0, body: JSON.parse(raw) as unknown }),
      );
    });
    request.on('error', rejectRequest);
    request.end(method === 'POST' ? '{}' : undefined);
  });
}
