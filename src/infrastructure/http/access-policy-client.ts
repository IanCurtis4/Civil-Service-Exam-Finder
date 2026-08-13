import { createRequire } from 'node:module';

import type { AccessPolicyAuditInput, AccessResourceType } from '../../domain/access-policy.js';
import {
  defaultResolveHostname,
  requestPinned,
  resolvePublicHttpUrl,
  type DnsLookup,
  type PinnedHttpRequester,
} from '../documents/safe-pdf.js';

type RobotsPolicy = {
  isAllowed(url: string, userAgent?: string): boolean | undefined;
  getMatchingLineNumber(url: string, userAgent?: string): number;
};

type RobotsCacheEntry = {
  policy: RobotsPolicy;
  expiresAt: number;
};

type AuthorizedDestination = {
  url: URL;
  address: string;
};

type ScheduledResponse = {
  response: Response;
  release: () => Promise<void>;
};

const require = createRequire(import.meta.url);
const robotsParser = require('robots-parser') as (url: string, robotsText: string) => RobotsPolicy;

export const ACCESS_POLICY_USER_AGENT =
  'CivilServiceExamFinder/0.1 (+local catalog; contact unavailable)';

export type AccessPolicyErrorCode =
  | 'invalid_url'
  | 'host_not_allowed'
  | 'private_host'
  | 'pci_protected_host'
  | 'robots_disallowed'
  | 'robots_unavailable'
  | 'redirect_limit'
  | 'network_error'
  | 'timeout';

export class AccessPolicyError extends Error {
  constructor(
    message: string,
    readonly code: AccessPolicyErrorCode,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'AccessPolicyError';
  }
}

export type AccessPolicyAuditSink = {
  record(input: AccessPolicyAuditInput): void;
};

export type AccessRequestOptions = {
  resourceType: AccessResourceType;
  allowedHosts?: readonly string[];
  headers?: NonNullable<RequestInit['headers']>;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  minIntervalMs?: number;
  concurrency?: number;
  rejectPciHosts?: boolean;
};

export type AccessResponse = {
  response: Response;
  finalUrl: string;
  release: () => Promise<void>;
};

export type AccessPolicyHttpClientOptions = {
  requestFn?: PinnedHttpRequester;
  resolveHostname?: DnsLookup;
  userAgent?: string;
  robotsTtlMs?: number;
  timeoutMs?: number;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  createTimeoutSignal?: (milliseconds: number) => AbortSignal;
  audit?: AccessPolicyAuditSink;
};

export class AccessPolicyHttpClient {
  private readonly requestFn: PinnedHttpRequester;
  private readonly resolveHostname: DnsLookup;
  private readonly userAgent: string;
  private readonly robotsTtlMs: number;
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly createTimeoutSignal: (milliseconds: number) => AbortSignal;
  private readonly auditSink: AccessPolicyAuditSink | undefined;
  private readonly robotsPolicies = new Map<string, RobotsCacheEntry>();
  private readonly loadingRobotsPolicies = new Map<string, Promise<RobotsPolicy>>();
  private readonly originStartQueues = new Map<string, Promise<void>>();
  private readonly lastRequestStartedAtByOrigin = new Map<string, number>();
  private readonly activeRequestsByOrigin = new Map<string, number>();
  private readonly originRequestWaiters = new Map<string, Array<() => void>>();

  constructor(options: AccessPolicyHttpClientOptions = {}) {
    this.requestFn = options.requestFn ?? requestPinned;
    this.resolveHostname = options.resolveHostname ?? defaultResolveHostname;
    this.userAgent = options.userAgent ?? ACCESS_POLICY_USER_AGENT;
    this.robotsTtlMs = options.robotsTtlMs ?? 5 * 60_000;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.now = options.now ?? Date.now;
    this.sleep =
      options.sleep ??
      ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
    this.createTimeoutSignal = options.createTimeoutSignal ?? AbortSignal.timeout;
    this.auditSink = options.audit;
  }

  async request(initialUrl: string, options: AccessRequestOptions): Promise<AccessResponse> {
    this.assertLimits(options);
    let currentUrl = initialUrl;
    const maxRedirects = options.maxRedirects ?? 3;
    for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
      const destination = await this.authorize(currentUrl, options);
      const scheduled = await this.requestDestination(destination, options);
      const { response } = scheduled;
      if (![301, 302, 303, 307, 308].includes(response.status)) {
        return { response, finalUrl: destination.url.href, release: scheduled.release };
      }

      const location = response.headers.get('location');
      await scheduled.release();
      this.audit({
        url: destination.url.href,
        origin: destination.url.origin,
        resourceType: options.resourceType,
        rule: 'http_redirect',
        result: 'redirect',
      });
      if (location === null || redirects === maxRedirects) {
        throw new AccessPolicyError('Redirecionamento inválido ou excessivo.', 'redirect_limit');
      }
      currentUrl = new URL(location, destination.url).href;
    }
    throw new AccessPolicyError('Redirecionamentos excessivos.', 'redirect_limit');
  }

  private assertLimits(options: AccessRequestOptions): void {
    const minIntervalMs = options.minIntervalMs ?? 0;
    const concurrency = options.concurrency ?? 1;
    if (!Number.isInteger(minIntervalMs) || minIntervalMs < 0) {
      throw new AccessPolicyError('Intervalo de requisição inválido.', 'invalid_url');
    }
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new AccessPolicyError('Concorrência de requisição inválida.', 'invalid_url');
    }
  }

  private async authorize(
    value: string,
    options: AccessRequestOptions,
  ): Promise<AuthorizedDestination> {
    let destination: AuthorizedDestination;
    try {
      destination = await resolvePublicHttpUrl(value, this.resolveHostname, {
        ...(options.rejectPciHosts === true ? { rejectPciHosts: true } : {}),
      });
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? String(error.code) : 'invalid_url';
      throw new AccessPolicyError(
        `Destino bloqueado pela política de acesso: ${error instanceof Error ? error.message : String(error)}`,
        isAccessPolicyErrorCode(code) ? code : 'invalid_url',
        { cause: error },
      );
    }
    if (
      options.allowedHosts !== undefined &&
      !options.allowedHosts.includes(destination.url.hostname.toLowerCase())
    ) {
      this.audit({
        url: destination.url.href,
        origin: destination.url.origin,
        resourceType: options.resourceType,
        rule: 'allowed_hosts',
        result: 'blocked',
      });
      throw new AccessPolicyError('URL fora da allowlist da fonte.', 'host_not_allowed');
    }

    const policy = await this.getRobotsPolicy(destination, options);
    const isAllowed = policy.isAllowed(destination.url.href, this.userAgent);
    const line = policy.getMatchingLineNumber(destination.url.href, this.userAgent);
    const rule = line >= 0 ? `robots.txt:line:${line}` : 'robots.txt:default';
    if (isAllowed !== true) {
      this.audit({
        url: destination.url.href,
        origin: destination.url.origin,
        resourceType: options.resourceType,
        rule,
        result: 'blocked',
      });
      throw new AccessPolicyError(
        `robots.txt não permite acessar ${destination.url.href} (${rule}).`,
        'robots_disallowed',
      );
    }
    this.audit({
      url: destination.url.href,
      origin: destination.url.origin,
      resourceType: options.resourceType,
      rule,
      result: 'allowed',
    });
    return destination;
  }

  private async getRobotsPolicy(
    destination: AuthorizedDestination,
    options: AccessRequestOptions,
  ): Promise<RobotsPolicy> {
    const cached = this.robotsPolicies.get(destination.url.origin);
    if (cached !== undefined && cached.expiresAt > this.now()) return cached.policy;

    const pending = this.loadingRobotsPolicies.get(destination.url.origin);
    if (pending !== undefined) return pending;
    const loading = this.loadRobotsPolicy(destination, options);
    this.loadingRobotsPolicies.set(destination.url.origin, loading);
    try {
      return await loading;
    } finally {
      this.loadingRobotsPolicies.delete(destination.url.origin);
    }
  }

  private async loadRobotsPolicy(
    destination: AuthorizedDestination,
    options: AccessRequestOptions,
  ): Promise<RobotsPolicy> {
    const robotsUrl = new URL('/robots.txt', destination.url).href;
    let robotsDestination: AuthorizedDestination;
    try {
      robotsDestination = await resolvePublicHttpUrl(robotsUrl, this.resolveHostname, {
        ...(options.rejectPciHosts === true ? { rejectPciHosts: true } : {}),
      });
    } catch (error) {
      this.auditUnavailable(destination, options, 'robots.txt:unavailable');
      throw new AccessPolicyError('Não foi possível validar robots.txt.', 'robots_unavailable', {
        cause: error,
      });
    }

    let scheduled: ScheduledResponse;
    try {
      scheduled = await this.requestDestination(robotsDestination, options, {
        accept: 'text/plain',
      });
    } catch (error) {
      this.auditUnavailable(destination, options, 'robots.txt:unavailable');
      throw this.asRobotsUnavailable(error);
    }
    try {
      const { response } = scheduled;
      if ([301, 302, 303, 307, 308].includes(response.status) || response.status >= 500) {
        throw new AccessPolicyError(
          'robots.txt está temporariamente indisponível.',
          'robots_unavailable',
        );
      }
      if (response.status === 404) {
        const policy = robotsParser(robotsUrl, 'User-agent: *\nAllow: /');
        this.cacheRobotsPolicy(destination.url.origin, policy);
        return policy;
      }
      if (!response.ok) {
        throw new AccessPolicyError('robots.txt está indisponível.', 'robots_unavailable');
      }
      const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      if (contentType !== 'text/plain') {
        throw new AccessPolicyError('robots.txt não retornou texto simples.', 'robots_unavailable');
      }
      const robotsText = await readTextWithLimit(
        response,
        512 * 1024,
        'robots.txt excede o limite permitido.',
      );
      const policy = robotsParser(robotsUrl, robotsText);
      this.cacheRobotsPolicy(destination.url.origin, policy);
      return policy;
    } catch (error) {
      this.auditUnavailable(destination, options, 'robots.txt:unavailable');
      throw this.asRobotsUnavailable(error);
    } finally {
      await scheduled.release();
    }
  }

  private cacheRobotsPolicy(origin: string, policy: RobotsPolicy): void {
    this.robotsPolicies.set(origin, { policy, expiresAt: this.now() + this.robotsTtlMs });
  }

  private asRobotsUnavailable(error: unknown): AccessPolicyError {
    if (error instanceof AccessPolicyError && error.code === 'robots_unavailable') return error;
    return new AccessPolicyError('Não foi possível validar robots.txt.', 'robots_unavailable', {
      cause: error,
    });
  }

  private auditUnavailable(
    destination: AuthorizedDestination,
    options: AccessRequestOptions,
    rule: string,
  ): void {
    this.audit({
      url: destination.url.href,
      origin: destination.url.origin,
      resourceType: options.resourceType,
      rule,
      result: 'unavailable',
    });
  }

  private async requestDestination(
    destination: AuthorizedDestination,
    options: AccessRequestOptions,
    additionalHeaders: NonNullable<RequestInit['headers']> = {},
  ): Promise<ScheduledResponse> {
    const releaseSlot = await this.acquireRequestSlot(
      destination.url.origin,
      options.concurrency ?? 1,
    );
    let timeout: AbortSignal | undefined;
    try {
      const response = await this.startRequestAtOrigin(
        destination.url.origin,
        options.minIntervalMs ?? 0,
        () => {
          timeout = this.createTimeoutSignal(options.timeoutMs ?? this.timeoutMs);
          return this.requestFn(destination.url, destination.address, {
            headers: {
              ...Object.fromEntries(new Headers(options.headers).entries()),
              ...Object.fromEntries(new Headers(additionalHeaders).entries()),
              'user-agent': this.userAgent,
            },
            redirect: 'manual',
            signal: timeout,
          });
        },
      );
      let released = false;
      return {
        response,
        release: async () => {
          if (released) return;
          released = true;
          try {
            void timeout;
            await response.body?.cancel();
          } catch {
            // O consumidor já pode ter esgotado ou cancelado o corpo.
          } finally {
            releaseSlot();
          }
        },
      };
    } catch (error) {
      releaseSlot();
      throw new AccessPolicyError(
        timeout?.aborted === true ? 'A requisição excedeu o tempo limite.' : 'Falha de rede.',
        timeout?.aborted === true ? 'timeout' : 'network_error',
        { cause: error },
      );
    }
  }

  private async startRequestAtOrigin<T>(
    origin: string,
    minIntervalMs: number,
    request: () => Promise<T>,
  ): Promise<T> {
    let releaseQueue: (() => void) | undefined;
    const previousStart = this.originStartQueues.get(origin) ?? Promise.resolve();
    const nextStart = new Promise<void>((resolve) => {
      releaseQueue = resolve;
    });
    this.originStartQueues.set(origin, nextStart);
    await previousStart;
    try {
      const lastStartedAt = this.lastRequestStartedAtByOrigin.get(origin);
      if (lastStartedAt !== undefined) {
        const remainingMs = minIntervalMs - (this.now() - lastStartedAt);
        if (remainingMs > 0) await this.sleep(remainingMs);
      }
      this.lastRequestStartedAtByOrigin.set(origin, this.now());
      return await request();
    } finally {
      releaseQueue?.();
    }
  }

  private async acquireRequestSlot(origin: string, concurrency: number): Promise<() => void> {
    const active = this.activeRequestsByOrigin.get(origin) ?? 0;
    if (active >= concurrency) {
      await new Promise<void>((resolve) => {
        const waiters = this.originRequestWaiters.get(origin) ?? [];
        waiters.push(resolve);
        this.originRequestWaiters.set(origin, waiters);
      });
    } else {
      this.activeRequestsByOrigin.set(origin, active + 1);
    }
    return () => {
      const waiters = this.originRequestWaiters.get(origin);
      const next = waiters?.shift();
      if (next === undefined) {
        this.activeRequestsByOrigin.set(origin, (this.activeRequestsByOrigin.get(origin) ?? 1) - 1);
      } else {
        next();
      }
    };
  }

  private audit(input: Omit<AccessPolicyAuditInput, 'evaluatedAt'>): void {
    this.auditSink?.record({ ...input, evaluatedAt: new Date(this.now()).toISOString() });
  }
}

function isAccessPolicyErrorCode(value: string): value is AccessPolicyErrorCode {
  return [
    'invalid_url',
    'host_not_allowed',
    'private_host',
    'pci_protected_host',
    'robots_disallowed',
    'robots_unavailable',
    'redirect_limit',
    'network_error',
    'timeout',
  ].includes(value);
}

async function readTextWithLimit(
  response: Response,
  maxBytes: number,
  tooLargeMessage: string,
): Promise<string> {
  const rawContentLength = response.headers.get('content-length');
  const contentLength = rawContentLength === null ? null : Number(rawContentLength);
  if (contentLength !== null && Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new AccessPolicyError(tooLargeMessage, 'robots_unavailable');
  }
  if (response.body === null)
    throw new AccessPolicyError('robots.txt não possui corpo.', 'robots_unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new AccessPolicyError(tooLargeMessage, 'robots_unavailable');
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel(error);
    throw error;
  } finally {
    reader.releaseLock();
  }
  const content = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    content.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(content);
}
