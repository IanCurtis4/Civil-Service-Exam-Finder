import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { URL } from 'node:url';

import {
  createExamFinderApplication,
  type ExamFinderApplication,
} from './application/exam-finder-application.js';
import { loadConfig, type AppConfig } from './config.js';
import { AccessPolicyError } from './infrastructure/http/access-policy-client.js';
import { inspectOcrDependencies } from './infrastructure/documents/ocr-dependencies.js';
import { SeedPreviewError } from './infrastructure/seeds/seed-preview.js';

export type LocalWebServer = {
  server: Server;
  url: string;
  close(): Promise<void>;
};

export async function startLocalWebServer(
  config: Pick<AppConfig, 'dataDir' | 'databasePath'> = loadConfig(),
  port = 4317,
): Promise<LocalWebServer> {
  const application = createExamFinderApplication(config);
  let expectedOrigin = '';
  const server = createServer(
    (request, response) => void route(request, response, application, expectedOrigin),
  );
  await new Promise<void>((resolveListen) => server.listen(port, '127.0.0.1', resolveListen));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('Não foi possível iniciar a interface local.');
  }
  expectedOrigin = `http://127.0.0.1:${address.port}`;
  return {
    server,
    url: expectedOrigin,
    close: async () => {
      application.close();
      await new Promise<void>((resolveClose, rejectClose) =>
        server.close((error) => (error === undefined ? resolveClose() : rejectClose(error))),
      );
    },
  };
}

async function route(
  request: IncomingMessage,
  response: ServerResponse,
  app: ExamFinderApplication,
  expectedOrigin: string,
): Promise<void> {
  try {
    if (request.headers.host !== new URL(expectedOrigin).host) {
      return json(response, 421, { error: 'Host local inválido.' });
    }
    const url = new URL(request.url ?? '/', expectedOrigin);
    if (request.method === 'GET' && url.pathname === '/') return html(response);
    if (request.method === 'GET' && url.pathname === '/api/notices') {
      return json(
        response,
        200,
        app.listNotices({
          ...(url.searchParams.get('q') === null ? {} : { search: url.searchParams.get('q')! }),
          ...(url.searchParams.get('uf') === null ? {} : { uf: url.searchParams.get('uf')! }),
          ...(url.searchParams.get('open') === 'true' ? { open: true } : {}),
          ...(url.searchParams.get('hasPdf') === 'true' ? { hasPdf: true } : {}),
        }),
      );
    }
    if (request.method === 'GET' && /^\/api\/notices\/[^/]+$/.test(url.pathname)) {
      const notice = app.getNotice(decodeURIComponent(url.pathname.slice('/api/notices/'.length)));
      return notice === undefined
        ? json(response, 404, { error: 'Concurso não encontrado.' })
        : json(response, 200, notice);
    }
    if (request.method === 'GET' && url.pathname === '/api/profiles') {
      return json(response, 200, app.listProfiles());
    }
    if (request.method === 'GET' && url.pathname === '/api/system/dependencies') {
      return json(response, 200, await inspectOcrDependencies());
    }
    if (request.method === 'GET' && url.pathname === '/api/seeds') {
      return json(response, 200, app.listSeeds());
    }
    if (request.method === 'GET' && /^\/api\/seeds\/[^/]+\/history$/.test(url.pathname)) {
      const seedId = decodeURIComponent(url.pathname.split('/')[3]!);
      return json(response, 200, app.seedHistory(seedId));
    }
    if (request.method === 'POST' && url.pathname === '/api/seeds/validate') {
      assertSameOrigin(request, expectedOrigin);
      const body = await readBody(request);
      const definition = requiredBodyValue(body, 'definition');
      return json(response, 200, {
        valid: true,
        definition: app.validateSeed(definition),
        diagnostics: [
          {
            code: 'schema_valid',
            severity: 'info',
            message: 'Configuração válida. Teste a prévia antes de salvar.',
          },
        ],
      });
    }
    if (request.method === 'POST' && url.pathname === '/api/seeds/preview') {
      assertSameOrigin(request, expectedOrigin);
      const body = await readBody(request);
      const preview = await app.previewSeedDefinition(requiredBodyValue(body, 'definition'));
      return json(response, 200, { preview, diagnostics: seedPreviewDiagnostics(preview) });
    }
    if (request.method === 'POST' && url.pathname === '/api/seeds') {
      assertSameOrigin(request, expectedOrigin);
      const body = await readBody(request);
      return json(response, 201, app.addSeed(requiredBodyValue(body, 'definition'), 'gui'));
    }
    if (request.method === 'POST' && /^\/api\/seeds\/[^/]+\/rollback$/.test(url.pathname)) {
      assertSameOrigin(request, expectedOrigin);
      const body = await readBody(request);
      const versionNumber = requiredPositiveInteger(body, 'versionNumber');
      const seedId = decodeURIComponent(url.pathname.split('/')[3]!);
      return json(response, 200, app.restoreSeedVersion(seedId, versionNumber));
    }
    if (
      request.method === 'POST' &&
      /^\/api\/seeds\/[^/]+\/automation-approval$/.test(url.pathname)
    ) {
      assertSameOrigin(request, expectedOrigin);
      const body = await readBody(request);
      const seedId = decodeURIComponent(url.pathname.split('/')[3]!);
      return json(
        response,
        200,
        app.approveSeedAutomaticDownload(
          seedId,
          requiredString(body, 'profileName'),
          requiredString(body, 'confirmation'),
        ),
      );
    }
    if (request.method === 'GET' && /^\/api\/seeds\/[^/]+\/automation-status$/.test(url.pathname)) {
      const seedId = decodeURIComponent(url.pathname.split('/')[3]!);
      const profileName = url.searchParams.get('profileName');
      if (profileName === null || profileName.trim() === '') {
        throw new Error('profileName Ã© obrigatÃ³rio.');
      }
      return json(response, 200, app.seedAutomationStatus(seedId, profileName));
    }
    if (request.method === 'POST' && url.pathname === '/api/seeds/sync') {
      assertSameOrigin(request, expectedOrigin);
      const body = await readBody(request);
      const seedIds = optionalStringArray(body, 'seedIds');
      return json(
        response,
        200,
        await app.syncAuthorizedSeeds(requiredString(body, 'profileName'), {
          ...(seedIds === undefined ? {} : { seedIds }),
        }),
      );
    }
    if (request.method === 'POST' && url.pathname === '/api/actions/sync') {
      assertSameOrigin(request, expectedOrigin);
      const body = await readBody(request);
      const profileName = optionalString(body, 'profileName');
      return json(
        response,
        200,
        await app.sync({
          ...(profileName === undefined ? {} : { profileName }),
        }),
      );
    }
    if (request.method === 'POST' && url.pathname === '/api/actions/retry') {
      assertSameOrigin(request, expectedOrigin);
      return json(response, 200, await app.retryDocuments());
    }
    if (request.method === 'POST' && /^\/api\/notices\/[^/]+\/open-folder$/.test(url.pathname)) {
      assertSameOrigin(request, expectedOrigin);
      const noticeId = decodeURIComponent(url.pathname.split('/')[3]!);
      const folder = app.getDocumentFolder(noticeId);
      if (folder === undefined)
        return json(response, 404, { error: 'Não há arquivo local para este concurso.' });
      spawn('explorer.exe', [folder], { detached: true, stdio: 'ignore' }).unref();
      return json(response, 200, { opened: true });
    }
    return json(response, 404, { error: 'Rota não encontrada.' });
  } catch (error) {
    return json(response, 400, errorPayload(error));
  }
}

function assertSameOrigin(request: IncomingMessage, expectedOrigin: string): void {
  if (request.headers.origin !== expectedOrigin) {
    throw new Error('Origem da requisição local não permitida.');
  }
}

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(value));
}

function html(response: ServerResponse): void {
  const nonce = randomBytes(16).toString('base64');
  response.writeHead(200, {
    'content-security-policy': `default-src 'self'; base-uri 'none'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'`,
    'content-type': 'text/html; charset=utf-8',
    'x-content-type-options': 'nosniff',
  });
  response.end(
    PAGE.replaceAll('__CSP_NONCE__', nonce)
      .replace('</style>', `${SEED_EDITOR_STYLE}</style>`)
      .replace(
        '</header>',
        '<span id="ocrStatus" role="status" aria-live="polite">Verificando OCR local…</span><button id="seedEditor">Editor de sementes</button></header>',
      )
      .replace(
        '<aside id="detail" class="detail"></aside>',
        `${SEED_EDITOR_PANEL.replace(
          'A autorização é explícita e registrada, mas ainda não inicia download: o motor de targeting continua em prévia nesta fase.',
          'A autorização é explícita, vinculada à configuração atual e revogada por edição ou rollback. Use a execução autorizada abaixo para iniciar uma coleta controlada.',
        ).replace(
          '</aside>',
          `${SEED_SYNC_CONTROLS}</aside>`,
        )}<aside id="detail" class="detail"></aside>`,
      )
      .replace(
        '</script></body>',
        `${SEED_EDITOR_SCRIPT}${SEED_SYNC_SCRIPT}${OCR_STATUS_SCRIPT}</script></body>`,
      ),
  );
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const maximumBytes = 1_000_000;
  const declaredLength = request.headers['content-length'];
  if (
    declaredLength !== undefined &&
    (!/^\d+$/.test(declaredLength) || Number(declaredLength) > maximumBytes)
  ) {
    throw new Error('O corpo da requisição excede o limite permitido.');
  }
  const chunks: Buffer[] = [];
  let byteLength = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    byteLength += buffer.byteLength;
    if (byteLength > maximumBytes)
      throw new Error('O corpo da requisição excede o limite permitido.');
    chunks.push(buffer);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  const parsed: unknown = raw === '' ? {} : JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('O corpo da requisição deve ser um objeto JSON.');
  }
  return parsed as Record<string, unknown>;
}

function requiredBodyValue(body: Record<string, unknown>, key: string): unknown {
  if (!(key in body)) throw new Error(`${key} é obrigatório.`);
  return body[key];
}

function optionalString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error(`${key} deve ser texto.`);
  return value;
}

function requiredString(body: Record<string, unknown>, key: string): string {
  const value = optionalString(body, key);
  if (value === undefined || value.trim() === '') throw new Error(`${key} é obrigatório.`);
  return value;
}

function optionalStringArray(body: Record<string, unknown>, key: string): string[] | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'string' || item.trim() === '')
  ) {
    throw new Error(`${key} deve ser uma lista de textos nÃ£o vazios.`);
  }
  return value.map((item) => item.trim());
}

function requiredPositiveInteger(body: Record<string, unknown>, key: string): number {
  const value = body[key];
  if (!Number.isInteger(value) || (value as number) < 1) {
    throw new Error(`${key} deve ser inteiro positivo.`);
  }
  return value as number;
}

function seedPreviewDiagnostics(preview: {
  candidates: readonly { documentUrls: readonly string[] }[];
  skippedCount: number;
}): Array<{ code: string; severity: 'info' | 'warning'; message: string }> {
  const inspected = preview.candidates.length + preview.skippedCount;
  const diagnostics: Array<{ code: string; severity: 'info' | 'warning'; message: string }> = [];
  if (preview.candidates.length === 0) {
    diagnostics.push({
      code: 'low_confidence',
      severity: 'warning',
      message: 'Baixa confiança: nenhum candidato foi extraído. Revise URL, seletores e regras.',
    });
  } else if (inspected > 0 && preview.skippedCount / inspected >= 0.8) {
    diagnostics.push({
      code: 'low_confidence',
      severity: 'warning',
      message: 'Baixa confiança: as regras filtraram pelo menos 80% dos itens encontrados.',
    });
  } else {
    diagnostics.push({
      code: 'preview_ready',
      severity: 'info',
      message: `${preview.candidates.length} candidato(s) leve(s) extraído(s); nenhum documento foi baixado.`,
    });
  }
  if (
    preview.candidates.length > 0 &&
    !preview.candidates.some((item) => item.documentUrls.length > 0)
  ) {
    diagnostics.push({
      code: 'no_documents',
      severity: 'warning',
      message:
        'Nenhum documento associado foi encontrado na prévia. A coleta automática não deve ser habilitada.',
    });
  }
  return diagnostics;
}

function errorPayload(error: unknown): {
  error: string;
  diagnostic?: { code: string; severity: 'warning'; message: string };
} {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof AccessPolicyError) {
    const diagnostics: Record<AccessPolicyError['code'], string> = {
      invalid_url: 'URL inválida. Informe HTTP/HTTPS público e completo.',
      host_not_allowed: 'Host fora da allowlist. Inclua somente o host público da fonte.',
      private_host: 'Destino privado ou local bloqueado pela proteção SSRF.',
      pci_protected_host: 'Destino PCI protegido não pode ser acessado automaticamente.',
      robots_disallowed: 'robots.txt não permite esta rota; a página não foi acessada.',
      robots_unavailable:
        'Não foi possível validar robots.txt com segurança; a prévia foi bloqueada.',
      redirect_limit: 'Redirecionamento inválido ou excessivo; revise a URL da fonte.',
      network_error: 'A fonte não pôde ser alcançada; revise URL e conectividade.',
      timeout: 'A fonte excedeu o tempo permitido para a prévia.',
    };
    return {
      error: message,
      diagnostic: { code: error.code, severity: 'warning', message: diagnostics[error.code] },
    };
  }
  if (message.includes('Seletor CSS malformado')) {
    return {
      error: message,
      diagnostic: {
        code: 'selector_invalid',
        severity: 'warning',
        message: 'Seletor CSS inválido. Corrija-o antes de testar ou salvar.',
      },
    };
  }
  if (message.includes('allowlist')) {
    return {
      error: message,
      diagnostic: {
        code: 'host_not_allowed',
        severity: 'warning',
        message: 'Host fora da allowlist. Inclua somente o host público da fonte.',
      },
    };
  }
  if (error instanceof SeedPreviewError) {
    return {
      error: message,
      diagnostic: {
        code: 'preview_invalid_response',
        severity: 'warning',
        message: 'A resposta da fonte não é compatível com o adaptador escolhido.',
      },
    };
  }
  return { error: message };
}

const SEED_EDITOR_STYLE = String.raw`
.seed-panel{box-sizing:border-box;position:fixed;inset:0 0 0 auto;width:min(720px,100%);background:#fff;box-shadow:-8px 0 30px #0003;overflow:auto;padding:24px;display:none;z-index:2}.seed-panel.show{display:block}.seed-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.seed-grid label{font-size:13px;font-weight:700}.seed-grid input,.seed-grid select{box-sizing:border-box;width:100%;margin-top:4px;padding:8px;border:1px solid #bac6d5;border-radius:7px;font:inherit}.seed-grid .wide{grid-column:1/-1}.seed-panel h3{margin:24px 0 8px}.seed-panel section>label{display:block;margin:10px 0;font-size:13px;font-weight:700}.seed-panel section>label select{margin-left:6px;padding:6px;border:1px solid #bac6d5;border-radius:7px}.seed-panel section>label input[type=checkbox]{margin:0 8px 0 0;vertical-align:middle}.seed-panel .diagnostic{padding:9px 11px;border-radius:7px;margin:7px 0;background:#e8edf5}.seed-panel .warning{background:#fff3d8;color:#6b4300}.seed-panel .seed-list button,.seed-panel .history button{margin:3px}.seed-panel .warning-box{background:#fff3d8;padding:12px;border-radius:8px;font-size:13px}.seed-panel .hidden{display:none}@media(max-width:760px){.seed-grid{grid-template-columns:1fr}.seed-panel{padding:18px}}
`;

const SEED_EDITOR_PANEL = String.raw`<aside id="seedPanel" class="seed-panel" aria-label="Editor de sementes"><button id="seedClose" class="close">Fechar</button><h2>Editor guiado de sementes</h2><p class="muted">A prévia usa a política central e nunca baixa documentos. Salvar também não inicia automação.</p><div class="seed-grid"><label>Identificador<input id="seedId" placeholder="programa-exemplo-editais"></label><label>Nome<input id="seedName" placeholder="Editais do programa"></label><label>Tipo<select id="seedType"><option value="listing_page">Página de listagem</option><option value="api">API JSON</option><option value="rss">RSS/Atom</option><option value="sitemap">Sitemap XML</option></select></label><label>Hosts permitidos<input id="seedHosts" placeholder="editais.exemplo.edu.br"></label><label class="wide"><span id="seedEndpointLabel">URL inicial</span><input id="seedEndpoint" placeholder="https://editais.exemplo.edu.br/abertos"></label><div id="seedListingFields" class="seed-grid wide"><label>Seletor do item<input id="seedItem" value=".opportunity"></label><label>Seletor do título<input id="seedTitle" value=".title"></label><label>Seletor do link de detalhe<input id="seedDetail" value=".detail"></label><label>Seletor da data (opcional)<input id="seedDate" value=".deadline"></label><label class="wide">Seletor de documentos (opcional)<input id="seedDocuments" value=".document"></label><label>Incluir termos (vírgulas)<input id="seedInclude" placeholder="mestrado, doutorado"></label><label>Excluir termos (vírgulas)<input id="seedExclude" placeholder="resultado, encerrado"></label><label>Páginas máximas<input id="seedMaxPages" type="number" value="1" min="1" max="10"></label><label>Profundidade máxima<input id="seedMaxDepth" type="number" value="0" min="0" max="2"></label></div><label>Intervalo mínimo (ms)<input id="seedInterval" type="number" value="1000" min="0" max="60000"></label><label>Concorrência<input id="seedConcurrency" type="number" value="1" min="1" max="4"></label><label class="wide">Limite de resposta (bytes)<input id="seedBytes" type="number" value="100000" min="1024" max="2000000"></label></div><div class="actions"><button id="seedValidate">Validar</button><button id="seedPreview" class="primary">Testar sem salvar</button><button id="seedSave">Salvar semente</button></div><div id="seedDiagnostics" aria-live="polite"></div><section><h3>Prévia</h3><div id="seedPreviewResult" class="muted">Nenhuma prévia executada.</div></section><section><h3>Sementes salvas</h3><div id="seedList" class="seed-list muted">Abra o editor para carregar.</div></section><section><h3>Histórico e rollback</h3><div id="seedHistory" class="history muted">Selecione uma semente salva.</div></section><section><h3>Downloads automáticos por perfil</h3><div class="warning-box">A autorização é explícita, vinculada à configuração atual e revogada por edição ou rollback. Use a execução autorizada abaixo para iniciar uma coleta controlada.</div><label>Perfil<select id="seedProfile"></select></label><label><input id="seedAutomationConfirm" type="checkbox"> Entendo que a execução autorizada poderá usar este perfil somente para esta semente.</label><button id="seedApprove">Registrar autorização</button></section></aside>`;

const SEED_SYNC_CONTROLS = String.raw`<section><h3>Execução autorizada</h3><p class="muted">Executa as sementes ativas para o perfil escolhido acima. Só um candidato <code>matched</code>, com um documento inequívoco e autorização ainda válida, pode ser baixado.</p><button id="seedSync" class="primary">Sincronizar sementes autorizadas</button><div id="seedSyncResult" class="muted" aria-live="polite">Selecione um perfil: sementes ativas sem aprovação ficam apenas em prévia; sementes pausadas ou bloqueadas não são executadas.</div></section>`;

const SEED_EDITOR_SCRIPT = String.raw`
const seedEditorButton=$('seedEditor');
if(seedEditorButton){
let currentSeedId=null;
const seedPanel=$('seedPanel');
const seedValue=id=>$(id).value.trim();
const seedNumber=id=>Number($(id).value);
const seedLines=id=>seedValue(id).split(',').map(value=>value.trim()).filter(Boolean);
const seedOptional=id=>{const value=seedValue(id);return value===''?undefined:value};
function renderSeedDiagnostics(items){const box=$('seedDiagnostics');box.replaceChildren();for(const item of items){const row=document.createElement('div');row.className='diagnostic '+(item.severity==='warning'?'warning':'');addText(row,item.message);box.append(row)}}
function seedDefinition(){const type=$('seedType').value;const common={version:'seed/v1',id:seedValue('seedId'),name:seedValue('seedName'),type,allowedHosts:seedLines('seedHosts'),minIntervalMs:seedNumber('seedInterval'),concurrency:seedNumber('seedConcurrency'),maxResponseBytes:seedNumber('seedBytes')};if(type==='listing_page'){const date=seedOptional('seedDate'),documentLinks=seedOptional('seedDocuments');return {...common,startUrl:seedValue('seedEndpoint'),selectors:{item:seedValue('seedItem'),title:seedValue('seedTitle'),detailLink:seedValue('seedDetail'),...(date===undefined?{}:{date}),...(documentLinks===undefined?{}:{documentLinks})},includePatterns:seedLines('seedInclude'),excludePatterns:seedLines('seedExclude'),maxPages:seedNumber('seedMaxPages'),maxDepth:seedNumber('seedMaxDepth')};}const endpointKey=type==='api'?'endpointUrl':type==='rss'?'feedUrl':'sitemapUrl';return {...common,[endpointKey]:seedValue('seedEndpoint')};}
function updateSeedType(){const type=$('seedType').value;$('seedListingFields').className=type==='listing_page'?'seed-grid wide':'seed-grid wide hidden';const labels={listing_page:'URL inicial',api:'URL da API',rss:'URL do feed',sitemap:'URL do sitemap'};$('seedEndpointLabel').textContent=labels[type];}
async function seedRequest(path,method,body){const options={method,headers:{'content-type':'application/json'}};if(body!==undefined)options.body=JSON.stringify(body);const response=await fetch(path,options),result=await response.json();if(!response.ok){renderSeedDiagnostics(result.diagnostic===undefined?[{severity:'warning',message:result.error||'Falha na operação.'}]:[result.diagnostic]);throw Error(result.diagnostic?.message||result.error||'Falha na operação.');}return result;}
function renderPreview(result){const box=$('seedPreviewResult');box.replaceChildren();renderSeedDiagnostics(result.diagnostics);const intro=document.createElement('p');addText(intro,result.preview.candidates.length+' candidato(s), '+result.preview.skippedCount+' item(ns) filtrado(s). Nenhum documento foi baixado.');box.append(intro);for(const candidate of result.preview.candidates){const row=document.createElement('div');const title=document.createElement('strong');addText(title,candidate.title);const details=document.createElement('div');details.className='muted';addText(details,candidate.url+' · documentos: '+(candidate.documentUrls.length===0?'nenhum':candidate.documentUrls.join(', ')));row.append(title,document.createElement('br'),details);box.append(row);}}
async function validateSeed(){try{const result=await seedRequest('/api/seeds/validate','POST',{definition:seedDefinition()});renderSeedDiagnostics(result.diagnostics)}catch{}}
async function previewSeed(){try{const result=await seedRequest('/api/seeds/preview','POST',{definition:seedDefinition()});renderPreview(result)}catch{}}
async function saveSeed(){try{await validateSeed();const stored=await seedRequest('/api/seeds','POST',{definition:seedDefinition()});currentSeedId=stored.definition.id;renderSeedDiagnostics([{severity:'info',message:'Semente salva. A prévia continua sem downloads.'}]);await loadSeedList();await loadSeedHistory(currentSeedId)}catch{}}
function populateSeed(definition){currentSeedId=definition.id;$('seedId').value=definition.id;$('seedName').value=definition.name;$('seedType').value=definition.type;$('seedHosts').value=(definition.allowedHosts||[]).join(', ');$('seedInterval').value=definition.minIntervalMs||0;$('seedConcurrency').value=definition.concurrency||1;$('seedBytes').value=definition.maxResponseBytes||100000;if(definition.type==='listing_page'){$('seedEndpoint').value=definition.startUrl;$('seedItem').value=definition.selectors.item;$('seedTitle').value=definition.selectors.title;$('seedDetail').value=definition.selectors.detailLink;$('seedDate').value=definition.selectors.date||'';$('seedDocuments').value=definition.selectors.documentLinks||'';$('seedInclude').value=definition.includePatterns.join(', ');$('seedExclude').value=definition.excludePatterns.join(', ');$('seedMaxPages').value=definition.maxPages;$('seedMaxDepth').value=definition.maxDepth;}else{$('seedEndpoint').value=definition.endpointUrl||definition.feedUrl||definition.sitemapUrl||'';}updateSeedType();}
async function loadSeedList(){try{const seeds=await seedRequest('/api/seeds','GET');const box=$('seedList');box.replaceChildren();if(seeds.length===0){addText(box,'Nenhuma semente salva.');return;}for(const stored of seeds){const row=document.createElement('div');addText(row,stored.definition.name+' · '+stored.state+' ');const edit=document.createElement('button');if(stored.definition.type==='manual'){edit.textContent='Ver histórico';edit.onclick=()=>void loadSeedHistory(stored.definition.id)}else{edit.textContent='Editar';edit.onclick=()=>{populateSeed(stored.definition);void loadSeedHistory(stored.definition.id)}}row.append(edit);box.append(row)}}catch{}}
async function loadSeedHistory(seedId){try{const versions=await seedRequest('/api/seeds/'+encodeURIComponent(seedId)+'/history','GET');const box=$('seedHistory');box.replaceChildren();for(const version of versions){const row=document.createElement('div');addText(row,'v'+version.versionNumber+' · '+version.createdAt+' ');const restore=document.createElement('button');restore.textContent='Restaurar';restore.onclick=async()=>{if(!window.confirm('Restaurar esta versão? A configuração atual permanecerá no histórico.'))return;try{const restored=await seedRequest('/api/seeds/'+encodeURIComponent(seedId)+'/rollback','POST',{versionNumber:version.versionNumber});populateSeed(restored.definition);renderSeedDiagnostics([{severity:'info',message:'Versão restaurada. Teste a prévia novamente antes de usar a semente.'}]);await loadSeedList();await loadSeedHistory(seedId)}catch{}};row.append(restore);box.append(row)}}catch{}}
async function loadProfiles(){try{const profiles=await seedRequest('/api/profiles','GET');const select=$('seedProfile');select.replaceChildren();for(const profile of profiles){const option=document.createElement('option');option.value=profile.name;option.textContent=profile.name;select.append(option)}if(profiles.length===0){const option=document.createElement('option');option.value='';option.textContent='Crie um perfil primeiro';select.append(option)}}catch{}}
async function approveSeedAutomation(){if(currentSeedId===null){renderSeedDiagnostics([{severity:'warning',message:'Salve ou selecione uma semente antes de autorizar um perfil.'}]);return;}if(!$('seedAutomationConfirm').checked){renderSeedDiagnostics([{severity:'warning',message:'Marque a confirmação explícita antes de registrar a autorização.'}]);return;}const profileName=$('seedProfile').value;if(profileName===''){renderSeedDiagnostics([{severity:'warning',message:'Escolha um perfil salvo antes de registrar a autorização.'}]);return;}if(!window.confirm('Registrar autorização para futura automação deste perfil? Isto não baixa documentos agora.'))return;try{await seedRequest('/api/seeds/'+encodeURIComponent(currentSeedId)+'/automation-approval','POST',{profileName,confirmation:'HABILITAR'});renderSeedDiagnostics([{severity:'info',message:'Autorização explícita registrada para o perfil selecionado.'}])}catch{}}
seedEditorButton.onclick=()=>{seedPanel.className='seed-panel show';updateSeedType();void loadSeedList();void loadProfiles();if(currentSeedId!==null)void loadSeedHistory(currentSeedId)};$('seedClose').onclick=()=>seedPanel.className='seed-panel';$('seedType').onchange=updateSeedType;$('seedValidate').onclick=()=>void validateSeed();$('seedPreview').onclick=()=>void previewSeed();$('seedSave').onclick=()=>void saveSeed();$('seedApprove').onclick=()=>void approveSeedAutomation();
}
`;

const SEED_SYNC_SCRIPT = String.raw`
const authorizedSeedSyncButton=$('seedSync');
if(authorizedSeedSyncButton){
async function refreshSeedAutomationSummary(){
  const profileName=$('seedProfile').value,box=$('seedSyncResult');
  if(profileName===''){box.textContent='Crie ou selecione um perfil para verificar autorizações.';return;}
  try{
    const seeds=await fetch('/api/seeds').then(response=>response.json());
    const states=await Promise.all(seeds.map(async seed=>{
      if(seed.state==='paused')return seed.definition.name+': pausada (não será executada).';
      if(seed.state==='blocked_by_robots')return seed.definition.name+': bloqueada por robots.txt (não será executada).';
      if(seed.state!=='active')return seed.definition.name+': '+seed.state+' (somente prévia indisponível para execução).';
      const status=await fetch('/api/seeds/'+encodeURIComponent(seed.definition.id)+'/automation-status?profileName='+encodeURIComponent(profileName)).then(response=>response.json());
      return seed.definition.name+(status.authorized?': autorizada para este perfil.':': apenas em prévia; autorização pendente.');
    }));
    box.textContent=states.join(' ');
  }catch{box.textContent='Não foi possível carregar o estado de autorização das sementes.';}
}
authorizedSeedSyncButton.onclick=async()=>{
  const profileName=$('seedProfile').value,box=$('seedSyncResult');
  if(profileName===''){addText(box,'Escolha um perfil salvo antes de sincronizar.');return;}
  if(!window.confirm('Executar somente as sementes autorizadas para este perfil?'))return;
  box.textContent='Executando com a política de acesso e robots.txt…';
  try{
    const response=await fetch('/api/seeds/sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({profileName})}),result=await response.json();
    if(!response.ok)throw Error(result.error||'Falha na sincronização autorizada.');
    box.textContent='Status: '+result.status+' · candidatos: '+result.counters.candidateCount+' · baixados: '+result.counters.downloadedCount+' · pendentes de autorização: '+result.counters.pendingAuthorizationCount+' · bloqueados: '+result.counters.blockedCount+' · falhas: '+result.counters.failedCount;
  }catch(error){
    box.textContent='Falha: '+(error instanceof Error?error.message:'operação não concluída.');
  }
}
$('seedProfile').onchange=()=>void refreshSeedAutomationSummary();
seedEditorButton?.addEventListener('click',()=>setTimeout(()=>void refreshSeedAutomationSummary(),0));
}
`;

const OCR_STATUS_SCRIPT = String.raw`
async function loadOcrStatus(){const box=$('ocrStatus');if(!box)return;try{const response=await fetch('/api/system/dependencies'),status=await response.json();if(!response.ok)throw Error(status.error||'status indisponível');box.textContent=status.available?'OCR disponível.':'OCR indisponível — instale Poppler e Tesseract.';box.title=status.message;box.setAttribute('aria-label',status.message)}catch{box.textContent='OCR indisponível.';box.title='Não foi possível verificar Poppler e Tesseract. O catálogo continua disponível.';box.setAttribute('aria-label',box.title)}}
void loadOcrStatus();
`;

const PAGE = String.raw`<!doctype html>
<html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Concursos locais</title><style nonce="__CSP_NONCE__">
:root{font-family:system-ui,sans-serif;color:#172033;background:#f5f7fb}body{margin:0}.top{background:#14253d;color:#fff;padding:22px max(24px,calc((100% - 1280px)/2));display:flex;gap:16px;align-items:center}.top h1{font-size:22px;margin:0;flex:1}button,.btn{border:0;border-radius:8px;padding:10px 14px;font-weight:700;cursor:pointer}.primary{background:#42d3a1;color:#063}.shell{max-width:1280px;margin:0 auto;padding:24px;display:grid;grid-template-columns:250px minmax(0,1fr);gap:22px}.card{background:#fff;border:1px solid #dde3ec;border-radius:12px;padding:16px;box-shadow:0 2px 8px #1b2a4120}.filters label{display:block;font-size:13px;font-weight:700;margin:14px 0 5px}.filters input{box-sizing:border-box;width:100%;padding:9px;border:1px solid #bac6d5;border-radius:7px}.filters input[type=checkbox]{width:auto;padding:0;margin:0 8px 0 0;vertical-align:middle}.filters button{margin-top:16px;width:100%;background:#e8edf5}.table{width:100%;border-collapse:collapse}.table th,.table td{text-align:left;padding:13px 9px;border-bottom:1px solid #e7ebf0;font-size:14px;overflow-wrap:anywhere}.table tr{cursor:pointer}.table tr:hover{background:#f1f7ff}.pill{border-radius:20px;padding:4px 8px;font-size:12px;font-weight:700;background:#e8edf5}.open{background:#d9f7e9;color:#17633d}.muted{color:#667085}.progress{display:none;position:fixed;inset:0;background:#10243c99;place-items:center}.progress.show{display:grid}.progress .card{width:min(420px,90vw)}progress{width:100%}.detail{box-sizing:border-box;position:fixed;inset:0 0 0 auto;width:min(650px,100%);background:#fff;box-shadow:-8px 0 30px #0003;overflow:auto;padding:24px;display:none}.detail.show{display:block}.close{float:right}.tags span{display:inline-block;margin:3px;padding:4px 7px;background:#e9efff;border-radius:14px;font-size:12px}pre{white-space:pre-wrap;background:#f6f8fb;padding:12px;border-radius:8px;max-height:260px;overflow:auto}.error{color:#a11}.actions{display:flex;gap:8px;flex-wrap:wrap}@media(max-width:760px){.top{padding:16px 14px;gap:8px;flex-wrap:wrap}.top h1{flex-basis:100%;font-size:20px}.top button{flex:1 1 auto;padding:9px 10px}.shell{grid-template-columns:1fr;padding:14px}.table{table-layout:fixed}.table th,.table td{padding:11px 7px}.table th:nth-child(1){width:44%}.table th:nth-child(2){width:10%}.table th:nth-child(3){width:19%}.table th:nth-child(5){width:27%}.table th:nth-child(4),.table td:nth-child(4){display:none}.detail{padding:18px}}
</style><body><header class="top"><h1>Concursos públicos</h1><button id="sync" class="primary">Sincronizar</button><button id="retry">Tentar novamente</button></header><main class="shell"><aside class="card filters"><strong>Filtros</strong><label>Busca</label><input id="q" placeholder="Título, órgão ou cargo"><label>UF</label><input id="uf" maxlength="2" placeholder="SP"><label><input id="open" type="checkbox"> Inscrições abertas</label><label><input id="pdf" type="checkbox"> Com PDF local</label><button id="apply">Aplicar filtros</button></aside><section class="card"><div id="summary" class="muted">Carregando…</div><table class="table"><thead><tr><th>Concurso</th><th>UF</th><th>Prazo</th><th>Inscrições</th><th>Download</th></tr></thead><tbody id="rows"></tbody></table></section></main><aside id="detail" class="detail"></aside><div id="progress" class="progress"><div class="card"><strong id="progressText">Executando…</strong><progress aria-label="Operação em andamento"></progress></div></div><script nonce="__CSP_NONCE__">
const $=id=>document.getElementById(id);const text=v=>String(v??'—');const safeUrl=v=>{try{const u=new URL(v);return ['http:','https:'].includes(u.protocol)?u.href:null}catch{return null}};
function addText(parent,value){parent.append(document.createTextNode(text(value)))}function td(row,value){const cell=document.createElement('td');addText(cell,value);row.append(cell);return cell}function error(message){$('summary').textContent=message;$('rows').replaceChildren();const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=5;cell.className='error';addText(cell,message);row.append(cell);$('rows').append(row)}
function link(label,value){const url=safeUrl(value);if(!url)return null;const anchor=document.createElement('a');anchor.className='btn';anchor.target='_blank';anchor.rel='noopener noreferrer';anchor.href=url;anchor.textContent=label;return anchor}
async function load(){const params=new URLSearchParams();if($('q').value)params.set('q',$('q').value);if($('uf').value)params.set('uf',$('uf').value);if($('open').checked)params.set('open','true');if($('pdf').checked)params.set('hasPdf','true');try{const response=await fetch('/api/notices?'+params),data=await response.json();if(!response.ok||!Array.isArray(data))return error(data&&typeof data.error==='string'?data.error:'Não foi possível aplicar os filtros.');$('summary').textContent=data.length+' concurso(s) encontrado(s)';$('rows').replaceChildren();if(data.length===0)return error('Nenhum concurso encontrado.');for(const notice of data){const row=document.createElement('tr');row.onclick=()=>void showDetail(notice.id);const main=td(row,'');const strong=document.createElement('strong');addText(strong,notice.title);main.append(strong,document.createElement('br'));const org=document.createElement('span');org.className='muted';addText(org,notice.organization);main.append(org);td(row,notice.uf);td(row,notice.registrationEnd);const registration=td(row,'');const pill=document.createElement('span');pill.className='pill '+notice.registrationStatus;addText(pill,notice.registrationStatus);registration.append(pill);td(row,notice.downloadStatus);$('rows').append(row)}}catch{return error('Não foi possível carregar o catálogo.')}}
async function showDetail(id){const response=await fetch('/api/notices/'+encodeURIComponent(id)),notice=await response.json();if(!response.ok)return error(notice.error||'Não foi possível abrir o concurso.');const detail=$('detail');detail.replaceChildren();detail.className='detail show';const close=document.createElement('button');close.className='close';close.textContent='Fechar';close.onclick=()=>detail.className='detail';detail.append(close);const title=document.createElement('h2');addText(title,notice.title);detail.append(title);const actions=document.createElement('div');actions.className='actions';for(const item of [link('Abrir origem',notice.sourceArticleUrl),link('Site oficial',notice.officialUrl)])if(item)actions.append(item);const folder=document.createElement('button');folder.textContent='Abrir pasta do edital';folder.onclick=()=>void openFolder(id);actions.append(folder);detail.append(actions);for(const [heading,content] of [['Tags',notice.tags.map(t=>t.label).join(', ')||'—'],['Arquivos',notice.documents.map(d=>d.label+' · '+d.status+(d.failureDetail?' — '+d.failureDetail:'')).join('\n')||'Sem arquivos.'],['Artigo',notice.articleSnapshots.at(-1)?.plainText||'Artigo ainda não capturado.']]){const h=document.createElement('h3');h.textContent=heading;const pre=document.createElement('pre');addText(pre,content);detail.append(h,pre)}}
async function act(name){$('progressText').textContent=name==='sync'?'Sincronizando catálogo…':'Tentando downloads falhos…';$('progress').className='progress show';try{const response=await fetch('/api/actions/'+name,{method:'POST'}),result=await response.json();if(!response.ok)throw Error(result.error);await load();alert('Concluído: '+JSON.stringify(result))}catch(e){alert('Falha: '+e.message)}finally{$('progress').className='progress'}}async function openFolder(id){const response=await fetch('/api/notices/'+encodeURIComponent(id)+'/open-folder',{method:'POST'}),result=await response.json();if(!response.ok)alert(result.error)}$('apply').onclick=()=>void load();$('sync').onclick=()=>void act('sync');$('retry').onclick=()=>void act('retry');load();
</script></body></html>`;
