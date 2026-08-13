import { createRequire } from 'node:module';

import pino from 'pino';

import type { AccessPolicyAuditSink } from './access-policy-client.js';

type RobotsPolicy = {
  isAllowed(url: string, userAgent?: string): boolean | undefined;
  getMatchingLineNumber(url: string, userAgent?: string): number;
};

const require = createRequire(import.meta.url);
const robotsParser = require('robots-parser') as (url: string, robotsText: string) => RobotsPolicy;

export const PCI_ARTICLE_USER_AGENT =
  'CivilServiceExamFinder/0.1 (+local catalog; contact unavailable)';

export class ArticleFetchError extends Error {
  constructor(
    message: string,
    readonly code: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ArticleFetchError';
  }
}

export type FetchedHtml = {
  url: string;
  status: number;
  html: string;
};

export type PoliteHttpClientOptions = {
  fetchFn?: typeof fetch;
  userAgent?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  minRequestIntervalMs?: number;
  concurrency?: number;
  robotsTtlMs?: number;
  now?: () => number;
  audit?: AccessPolicyAuditSink;
  sleep?: (milliseconds: number) => Promise<void>;
  logger?: pino.Logger;
};

export class PciArticleHttpClient {
  private readonly fetchFn: typeof fetch;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly minRequestIntervalMs: number;
  private readonly concurrency: number;
  private readonly robotsTtlMs: number;
  private readonly now: () => number;
  private readonly auditSink: AccessPolicyAuditSink | undefined;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly logger: pino.Logger;
  private robotsPolicy: { policy: RobotsPolicy; expiresAt: number } | null = null;
  private loadingRobotsPolicy: Promise<RobotsPolicy> | null = null;
  private lastRequestStartedAt: number | null = null;
  private courtesyQueue: Promise<void> = Promise.resolve();
  private activeArticleFetches = 0;
  private readonly articleFetchWaiters: Array<() => void> = [];

  constructor(options: PoliteHttpClientOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.userAgent = options.userAgent ?? PCI_ARTICLE_USER_AGENT;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 500;
    this.minRequestIntervalMs = options.minRequestIntervalMs ?? 250;
    this.concurrency = options.concurrency ?? 2;
    this.robotsTtlMs = options.robotsTtlMs ?? 5 * 60_000;
    this.now = options.now ?? Date.now;
    this.auditSink = options.audit;
    this.sleep =
      options.sleep ??
      ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
    this.logger = options.logger ?? pino({ enabled: false });
  }

  async fetchArticle(url: string): Promise<FetchedHtml> {
    this.assertAllowedArticleUrl(url);
    this.assertValidLimits();
    const release = await this.acquireArticleFetchSlot();
    try {
      const policy = await this.getRobotsPolicy();
      const ruleLine = policy.getMatchingLineNumber(url, this.userAgent);
      const rule = ruleLine >= 0 ? `robots.txt:line:${ruleLine}` : 'robots.txt:default';
      if (policy.isAllowed(url, this.userAgent) !== true) {
        this.audit(url, rule, 'blocked');
        throw new ArticleFetchError(`robots.txt não permite acessar ${url}.`, 'robots_disallowed');
      }
      this.audit(url, rule, 'allowed');

      const response = await this.requestWithRetry(url);
      const html = await response.text();
      return { url, status: response.status, html };
    } finally {
      release();
    }
  }

  async fetchArticles(urls: readonly string[]): Promise<FetchedHtml[]> {
    return Promise.all(urls.map((url) => this.fetchArticle(url)));
  }

  private assertValidLimits(): void {
    if (!Number.isInteger(this.concurrency) || this.concurrency < 1) {
      throw new ArticleFetchError(
        'A concorrência deve ser um inteiro maior que zero.',
        'invalid_concurrency',
      );
    }
    if (!Number.isInteger(this.minRequestIntervalMs) || this.minRequestIntervalMs < 0) {
      throw new ArticleFetchError(
        'O intervalo mínimo entre requisições deve ser um inteiro não negativo.',
        'invalid_request_interval',
      );
    }
  }

  private async acquireArticleFetchSlot(): Promise<() => void> {
    if (this.activeArticleFetches >= this.concurrency) {
      await new Promise<void>((resolve) => this.articleFetchWaiters.push(resolve));
    } else {
      this.activeArticleFetches += 1;
    }

    return () => {
      const next = this.articleFetchWaiters.shift();
      if (next === undefined) {
        this.activeArticleFetches -= 1;
      } else {
        next();
      }
    };
  }

  private assertAllowedArticleUrl(value: string): void {
    let url: URL;
    try {
      url = new URL(value);
    } catch (error) {
      throw new ArticleFetchError(`URL de notícia inválida: ${value}`, 'invalid_url', {
        cause: error,
      });
    }

    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'www.pciconcursos.com.br' ||
      !url.pathname.startsWith('/noticias/')
    ) {
      throw new ArticleFetchError(
        `URL de notícia fora da allowlist pública do PCI: ${value}`,
        'disallowed_url',
      );
    }
  }

  private async getRobotsPolicy(): Promise<RobotsPolicy> {
    if (this.robotsPolicy !== null && this.robotsPolicy.expiresAt > this.now()) {
      return this.robotsPolicy.policy;
    }
    if (this.loadingRobotsPolicy !== null) return this.loadingRobotsPolicy;
    this.loadingRobotsPolicy = this.fetchRobotsPolicy();
    try {
      const policy = await this.loadingRobotsPolicy;
      this.robotsPolicy = { policy, expiresAt: this.now() + this.robotsTtlMs };
      return policy;
    } finally {
      this.loadingRobotsPolicy = null;
    }
  }

  private async fetchRobotsPolicy(): Promise<RobotsPolicy> {
    const robotsUrl = 'https://www.pciconcursos.com.br/robots.txt';
    try {
      const response = await this.requestWithRetry(robotsUrl);
      const robotsText = await response.text();
      this.logger.debug({ robotsUrl }, 'Política robots.txt carregada');
      return robotsParser(robotsUrl, robotsText);
    } catch (error) {
      this.audit(robotsUrl, 'robots.txt:unavailable', 'unavailable');
      throw new ArticleFetchError(
        'Não foi possível validar robots.txt do PCI; a captura foi bloqueada.',
        'robots_unavailable',
        { cause: error },
      );
    }
  }

  private audit(url: string, rule: string, result: 'allowed' | 'blocked' | 'unavailable'): void {
    this.auditSink?.record({
      url,
      origin: new URL(url).origin,
      resourceType: 'detail',
      rule,
      result,
      evaluatedAt: new Date(this.now()).toISOString(),
    });
  }

  private async requestWithRetry(url: string): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        const response = await this.requestOnce(url);
        if (!this.shouldRetryResponse(response) || attempt === this.maxRetries) {
          if (!response.ok) {
            throw new ArticleFetchError(
              `A notícia respondeu HTTP ${response.status}: ${url}`,
              'http_error',
            );
          }
          return response;
        }
        await this.waitBeforeRetry(attempt, url, `HTTP ${response.status}`);
      } catch (error) {
        lastError = error;
        if (error instanceof ArticleFetchError && error.code === 'http_error') {
          throw error;
        }
        if (attempt === this.maxRetries) {
          break;
        }
        await this.waitBeforeRetry(attempt, url, 'erro de rede/timeout');
      }
    }

    const reason = lastError instanceof Error ? lastError.message : String(lastError);
    throw new ArticleFetchError(`Não foi possível buscar ${url}: ${reason}`, 'request_failed', {
      cause: lastError,
    });
  }

  private async requestOnce(url: string): Promise<Response> {
    await this.waitForCourtesyInterval();
    const timeout = AbortSignal.timeout(this.timeoutMs);
    try {
      return await this.fetchFn(url, {
        headers: { 'user-agent': this.userAgent, accept: 'text/html,application/xhtml+xml' },
        redirect: 'error',
        signal: timeout,
      });
    } catch (error) {
      const code = timeout.aborted ? 'timeout' : 'network_error';
      throw new ArticleFetchError(`Falha ao buscar ${url}.`, code, { cause: error });
    }
  }

  private async waitForCourtesyInterval(): Promise<void> {
    let releaseQueue: (() => void) | undefined;
    const previousRequest = this.courtesyQueue;
    this.courtesyQueue = new Promise((resolve) => {
      releaseQueue = resolve;
    });

    await previousRequest;
    try {
      if (this.lastRequestStartedAt !== null) {
        const elapsedMs = Date.now() - this.lastRequestStartedAt;
        const remainingMs = this.minRequestIntervalMs - elapsedMs;
        if (remainingMs > 0) {
          await this.sleep(remainingMs);
        }
      }
      this.lastRequestStartedAt = Date.now();
    } finally {
      releaseQueue?.();
    }
  }

  private shouldRetryResponse(response: Response): boolean {
    return response.status === 408 || response.status === 429 || response.status >= 500;
  }

  private async waitBeforeRetry(attempt: number, url: string, reason: string): Promise<void> {
    const delayMs = this.retryBaseDelayMs * 2 ** attempt;
    this.logger.warn({ attempt: attempt + 1, delayMs, url, reason }, 'Repetindo requisição HTTP');
    await this.sleep(delayMs);
  }
}
