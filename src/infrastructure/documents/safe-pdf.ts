import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request as httpRequest, type RequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isAbsolute, join, posix, relative, resolve } from 'node:path';
import { isIP } from 'node:net';
import {
  AccessPolicyError,
  AccessPolicyHttpClient,
  type AccessPolicyAuditSink,
  type AccessResponse,
} from '../http/access-policy-client.js';

export type DnsLookup = (hostname: string) => Promise<readonly string[]>;

export type PdfDownloadOptions = {
  dataDirectory: string;
  fetchFn?: typeof fetch;
  requestFn?: PinnedHttpRequester;
  resolveHostname?: DnsLookup;
  maxBytes?: number;
  maxOfficialPageBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  audit?: AccessPolicyAuditSink;
  accessClient?: AccessPolicyHttpClient;
};

export type PinnedHttpRequester = (
  url: URL,
  address: string,
  init: RequestInit,
) => Promise<Response>;

export type SavedPdf = {
  finalUrl: string;
  originHost: string;
  contentSha256: string;
  relativePath: string;
  mimeType: string;
  byteSize: number;
};

export type SafePdfDownloadOptions = {
  /** Restricts this one automatic download, including every redirect hop. */
  allowedHosts?: readonly string[];
};

export class PdfSafetyError extends Error {
  constructor(
    message: string,
    readonly code: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'PdfSafetyError';
  }
}

type Ipv4Octets = readonly [number, number, number, number];
type Ipv6Words = readonly [number, number, number, number, number, number, number, number];

function parseIpv4(address: string): Ipv4Octets | null {
  const parts = address.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d+$/.test(part))) return null;
  const [first, second, third, fourth] = parts;
  if (first === undefined || second === undefined || third === undefined || fourth === undefined)
    return null;
  const octets: Ipv4Octets = [Number(first), Number(second), Number(third), Number(fourth)];
  return octets.every((octet) => octet >= 0 && octet <= 255) ? octets : null;
}

function isNonPublicIpv4(address: string): boolean {
  const octets = parseIpv4(address);
  if (octets === null) return true;
  const [a, b, c] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 31 && c === 196) ||
    (a === 192 && b === 52 && c === 193) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 175 && c === 48) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

function parseIpv6(address: string): Ipv6Words | null {
  const normalized = address.toLowerCase();
  const splitAt = normalized.indexOf('::');
  if (splitAt !== normalized.lastIndexOf('::')) return null;

  const parseSide = (value: string): string[] | null => {
    const groups = value === '' ? [] : value.split(':');
    const ipv4Index = groups.findIndex((group) => group.includes('.'));
    if (ipv4Index !== -1) {
      if (ipv4Index !== groups.length - 1) return null;
      const ipv4 = groups[ipv4Index];
      if (ipv4 === undefined) return null;
      const octets = parseIpv4(ipv4);
      if (octets === null) return null;
      groups.splice(
        ipv4Index,
        1,
        ((octets[0] << 8) | octets[1]).toString(16),
        ((octets[2] << 8) | octets[3]).toString(16),
      );
    }
    return groups.every((group) => /^[0-9a-f]{1,4}$/.test(group)) ? groups : null;
  };
  const left = parseSide(splitAt === -1 ? normalized : normalized.slice(0, splitAt));
  const right = splitAt === -1 ? [] : parseSide(normalized.slice(splitAt + 2));
  if (left === null || right === null) return null;
  const groupCount = left.length + right.length;
  if (splitAt === -1 && groupCount !== 8) return null;
  if (splitAt !== -1 && groupCount >= 8) return null;
  const expanded =
    splitAt === -1 ? left : [...left, ...Array<string>(8 - groupCount).fill('0'), ...right];
  if (expanded.length !== 8) return null;
  const words = expanded.map((group) => Number.parseInt(group, 16));
  return [words[0]!, words[1]!, words[2]!, words[3]!, words[4]!, words[5]!, words[6]!, words[7]!];
}

function isNonPublicIpv6(address: string): boolean {
  const words = parseIpv6(address);
  if (words === null) return true;
  const isAllZero = words.every((word) => word === 0);
  const isLoopback = words.slice(0, 7).every((word) => word === 0) && words[7] === 1;
  const isUniqueLocal = (words[0] & 0xfe00) === 0xfc00;
  const isLinkLocal = (words[0] & 0xffc0) === 0xfe80;
  const isMulticast = (words[0] & 0xff00) === 0xff00;
  if (isAllZero || isLoopback || isUniqueLocal || isLinkLocal || isMulticast) return true;

  const embeddedIpv4 = `${words[6] >> 8}.${words[6] & 0xff}.${words[7] >> 8}.${words[7] & 0xff}`;
  const isIpv4Mapped = words.slice(0, 5).every((word) => word === 0) && words[5] === 0xffff;
  const isIpv4Compatible = words.slice(0, 6).every((word) => word === 0);
  return (isIpv4Mapped || isIpv4Compatible) && isNonPublicIpv4(embeddedIpv4);
}

function isNonPublicIp(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, '');
  const family = isIP(normalized);
  if (family === 4) return isNonPublicIpv4(normalized);
  if (family === 6) return isNonPublicIpv6(normalized);
  return false;
}

export function isPublicIp(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, '');
  return isIP(normalized) !== 0 && !isNonPublicIp(normalized);
}

export function isPciHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.$/, '');
  return normalized === 'pciconcursos.com.br' || normalized.endsWith('.pciconcursos.com.br');
}

export async function defaultResolveHostname(hostname: string): Promise<readonly string[]> {
  return (await lookup(hostname, { all: true, verbatim: true })).map((entry) => entry.address);
}

export function resolvePublicHttpUrl(
  value: string,
  resolveHostname: DnsLookup,
  options: { rejectPciHosts?: boolean } = {},
): Promise<{ url: URL; address: string }> {
  let url: URL;
  try {
    url = new URL(value);
  } catch (error) {
    throw new PdfSafetyError(`URL inválida: ${value}`, 'invalid_url', { cause: error });
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new PdfSafetyError(
      'A URL do documento deve ser HTTP(S) público sem credenciais.',
      'disallowed_url',
    );
  }
  if (options.rejectPciHosts === true && isPciHost(url.hostname)) {
    throw new PdfSafetyError(
      'O fluxo automático de documentos não acessa hosts do PCI Concursos.',
      'pci_protected_host',
    );
  }
  if (
    url.hostname === 'localhost' ||
    url.hostname.endsWith('.local') ||
    isNonPublicIp(url.hostname)
  ) {
    throw new PdfSafetyError('O host do documento é local ou privado.', 'private_host');
  }
  return resolveHostname(url.hostname).then((addresses) => {
    if (addresses.length === 0 || addresses.some((address) => !isPublicIp(address))) {
      throw new PdfSafetyError(
        'O host do documento resolve para endereço local ou privado.',
        'private_host',
      );
    }
    return { url, address: addresses[0]! };
  });
}

function headersFromNodeResponse(headers: Record<string, string | string[] | undefined>): Headers {
  const result = new Headers();
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) result.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  return result;
}

export async function requestPinned(
  url: URL,
  address: string,
  init: RequestInit,
): Promise<Response> {
  return new Promise<Response>((resolveResponse, reject) => {
    const transport = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const family = isIP(address);
    const options: RequestOptions = {
      method: 'GET',
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      signal: init.signal ?? undefined,
      lookup: (_hostname, options, callback) => {
        if (options.all) {
          callback(null, [{ address, family }]);
          return;
        }
        callback(null, address, family);
      },
      ...(url.protocol === 'https:' ? { servername: url.hostname } : {}),
    };
    const request = transport(url, options, (response) => {
      resolveResponse(
        new Response(Readable.toWeb(response) as ReadableStream, {
          status: response.statusCode ?? 0,
          statusText: response.statusMessage ?? '',
          headers: headersFromNodeResponse(response.headers),
        }),
      );
    });
    request.once('error', reject);
    request.end();
  });
}

export class SafePdfDownloader {
  private readonly dataDirectory: string;
  private readonly maxBytes: number;
  private readonly maxOfficialPageBytes: number;
  private readonly timeoutMs: number;
  private readonly maxRedirects: number;
  private readonly accessClient: AccessPolicyHttpClient;

  constructor(options: PdfDownloadOptions) {
    this.dataDirectory = resolve(options.dataDirectory);
    this.maxBytes = options.maxBytes ?? 25 * 1024 * 1024;
    this.maxOfficialPageBytes = options.maxOfficialPageBytes ?? 2 * 1024 * 1024;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.maxRedirects = options.maxRedirects ?? 3;
    const requestFn =
      options.requestFn ??
      (options.fetchFn === undefined
        ? undefined
        : async (url: URL, _address: string, init: RequestInit) => options.fetchFn!(url, init));
    this.accessClient =
      options.accessClient ??
      new AccessPolicyHttpClient({
        ...(requestFn === undefined ? {} : { requestFn }),
        ...(options.resolveHostname === undefined
          ? {}
          : { resolveHostname: options.resolveHostname }),
        timeoutMs: this.timeoutMs,
        ...(options.audit === undefined ? {} : { audit: options.audit }),
      });
  }

  async download(
    noticeId: string,
    url: string,
    options: SafePdfDownloadOptions = {},
  ): Promise<SavedPdf> {
    const fetched = await this.fetchFollowingRedirects(
      url,
      'document',
      this.maxBytes,
      options.allowedHosts,
    );
    try {
      const { response, finalUrl } = fetched;
      const mimeType =
        response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
      if (mimeType !== 'application/pdf') {
        throw new PdfSafetyError(
          'O Content-Type do documento não é application/pdf.',
          'invalid_content_type',
        );
      }
      if (response.body === null) {
        throw new PdfSafetyError('O documento não possui corpo para download.', 'empty_response');
      }
      return await this.storeStream(noticeId, response.body, finalUrl, mimeType);
    } finally {
      await fetched.release();
    }
  }

  async fetchOfficialPage(url: string): Promise<string> {
    const fetched = await this.fetchFollowingRedirects(url, 'detail', this.maxOfficialPageBytes);
    try {
      const { response } = fetched;
      const mimeType =
        response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
      if (mimeType !== 'text/html' && mimeType !== 'application/xhtml+xml') {
        throw new PdfSafetyError(
          'A página oficial não retornou HTML.',
          'invalid_page_content_type',
        );
      }
      return await this.readTextWithLimit(response, this.maxOfficialPageBytes);
    } finally {
      await fetched.release();
    }
  }

  async importLocal(noticeId: string, filePath: string): Promise<SavedPdf> {
    const details = statSync(filePath);
    if (!details.isFile()) {
      throw new PdfSafetyError('A importação manual exige um arquivo regular.', 'not_regular_file');
    }
    if (details.size > this.maxBytes) {
      throw new PdfSafetyError('O arquivo manual excede o limite configurado.', 'file_too_large');
    }
    return this.storeStream(
      noticeId,
      Readable.toWeb(createReadStream(filePath)) as ReadableStream,
      'manual://local',
      'application/pdf',
    );
  }

  /** Removes a duplicate local copy after its database document was merged. */
  async discard(relativePath: string): Promise<void> {
    const documentsDirectory = resolve(this.dataDirectory, 'documents');
    const filePath = resolve(this.dataDirectory, ...relativePath.split('/'));
    const pathWithinDocuments = relative(documentsDirectory, filePath);
    if (
      pathWithinDocuments === '' ||
      pathWithinDocuments.startsWith('..') ||
      isAbsolute(pathWithinDocuments)
    ) {
      return;
    }
    rmSync(filePath, { force: true });
  }

  private async fetchFollowingRedirects(
    initialUrl: string,
    resourceType: 'detail' | 'document',
    maxBytes: number,
    allowedHosts?: readonly string[],
  ): Promise<AccessResponse> {
    try {
      const fetched = await this.accessClient.request(initialUrl, {
        resourceType,
        maxBytes,
        timeoutMs: this.timeoutMs,
        maxRedirects: this.maxRedirects,
        rejectPciHosts: true,
        ...(allowedHosts === undefined ? {} : { allowedHosts }),
      });
      if (!fetched.response.ok) {
        await fetched.release();
        throw new PdfSafetyError(
          `Download respondeu HTTP ${fetched.response.status}.`,
          'http_error',
        );
      }
      return fetched;
    } catch (error) {
      if (error instanceof PdfSafetyError) throw error;
      if (error instanceof AccessPolicyError) {
        throw new PdfSafetyError(error.message, error.code, { cause: error });
      }
      throw new PdfSafetyError('Falha de rede ao baixar o documento.', 'network_error', {
        cause: error,
      });
    }
  }

  private async storeStream(
    noticeId: string,
    body: ReadableStream,
    finalUrl: string,
    mimeType: string,
  ): Promise<SavedPdf> {
    if (!/^[a-zA-Z0-9-]+$/.test(noticeId)) {
      throw new PdfSafetyError('Identificador local do concurso inválido.', 'invalid_notice_id');
    }
    const directory = join(this.dataDirectory, 'documents', noticeId);
    mkdirSync(directory, { recursive: true });
    const temporaryPath = join(directory, `.${randomUUID()}.tmp`);
    const hash = createHash('sha256');
    const maxBytes = this.maxBytes;
    let byteSize = 0;
    let prefix = Buffer.alloc(0);
    const guard = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        const buffer = Buffer.from(chunk);
        byteSize += buffer.length;
        if (byteSize > maxBytes) {
          callback(
            new PdfSafetyError('O documento excede o limite configurado.', 'file_too_large'),
          );
          return;
        }
        if (prefix.length < 5) {
          prefix = Buffer.concat([prefix, buffer]).subarray(0, 5);
        }
        hash.update(buffer);
        callback(null, buffer);
      },
    });
    try {
      await pipeline(
        Readable.fromWeb(body),
        guard,
        createWriteStream(temporaryPath, { flags: 'wx' }),
      );
      if (!prefix.equals(Buffer.from('%PDF-'))) {
        throw new PdfSafetyError(
          'A assinatura do arquivo não corresponde a PDF.',
          'invalid_pdf_signature',
        );
      }
      const contentSha256 = hash.digest('hex');
      const relativePath = posix.join('documents', noticeId, `${contentSha256}.pdf`);
      const finalPath = join(this.dataDirectory, ...relativePath.split('/'));
      if (existsSync(finalPath)) {
        rmSync(temporaryPath, { force: true });
      } else {
        renameSync(temporaryPath, finalPath);
      }
      return {
        finalUrl,
        originHost: finalUrl.startsWith('manual://') ? '' : new URL(finalUrl).hostname,
        contentSha256,
        relativePath,
        mimeType,
        byteSize,
      };
    } catch (error) {
      rmSync(temporaryPath, { force: true });
      throw error;
    }
  }

  private async readTextWithLimit(response: Response, maxBytes: number): Promise<string> {
    const contentLength = response.headers.get('content-length');
    const declaredLength = contentLength === null ? null : Number(contentLength);
    if (Number.isFinite(declaredLength) && declaredLength !== null && declaredLength > maxBytes) {
      throw new PdfSafetyError(
        'A página oficial excede o limite configurado.',
        'official_page_too_large',
      );
    }
    if (response.body === null) {
      throw new PdfSafetyError('A página oficial não possui corpo.', 'empty_response');
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let byteSize = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        byteSize += value.byteLength;
        if (byteSize > maxBytes) {
          throw new PdfSafetyError(
            'A página oficial excede o limite configurado.',
            'official_page_too_large',
          );
        }
        chunks.push(value);
      }
    } catch (error) {
      await reader.cancel(error);
      throw error;
    } finally {
      reader.releaseLock();
    }
    const content = new Uint8Array(byteSize);
    let offset = 0;
    for (const chunk of chunks) {
      content.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(content);
  }
}
