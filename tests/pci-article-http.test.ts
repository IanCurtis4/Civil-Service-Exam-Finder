import { describe, expect, it } from 'vitest';

import { PciArticleHttpClient } from '../src/infrastructure/http/polite-http-client.js';
import type { ArticleFetchError } from '../src/infrastructure/http/polite-http-client.js';

const articleUrl = 'https://www.pciconcursos.com.br/noticias/exemplo';
const allowedRobots = 'User-agent: *\nAllow: /noticias/\nDisallow: /pdf/\n';

describe('PciArticleHttpClient', () => {
  it('loads robots, retries a transient response, and sends an identifiable user agent', async () => {
    const requestedUrls: string[] = [];
    const userAgents: string[] = [];
    const delays: number[] = [];
    let articleAttempts = 0;
    const client = new PciArticleHttpClient({
      maxRetries: 1,
      retryBaseDelayMs: 25,
      minRequestIntervalMs: 0,
      sleep: async (milliseconds) => {
        delays.push(milliseconds);
      },
      fetchFn: async (input, init) => {
        const url = String(input);
        requestedUrls.push(url);
        userAgents.push(new Headers(init?.headers).get('user-agent') ?? '');
        if (url.endsWith('/robots.txt')) {
          return new Response(allowedRobots);
        }
        articleAttempts += 1;
        return articleAttempts === 1
          ? new Response('indisponível', { status: 503 })
          : new Response('<html><body>OK</body></html>');
      },
    });

    await expect(client.fetchArticle(articleUrl)).resolves.toEqual({
      url: articleUrl,
      status: 200,
      html: '<html><body>OK</body></html>',
    });
    expect(requestedUrls).toEqual([
      'https://www.pciconcursos.com.br/robots.txt',
      articleUrl,
      articleUrl,
    ]);
    expect(userAgents.every((userAgent) => userAgent.includes('CivilServiceExamFinder'))).toBe(
      true,
    );
    expect(delays).toEqual([25]);
  });

  it('does not request an article forbidden by robots', async () => {
    const requestedUrls: string[] = [];
    const client = new PciArticleHttpClient({
      fetchFn: async (input) => {
        requestedUrls.push(String(input));
        return new Response('User-agent: *\nDisallow: /noticias/\n');
      },
    });

    await expect(client.fetchArticle(articleUrl)).rejects.toMatchObject<ArticleFetchError>({
      code: 'robots_disallowed',
    });
    expect(requestedUrls).toEqual(['https://www.pciconcursos.com.br/robots.txt']);
  });

  it('does not retain an expired robots policy between article captures', async () => {
    let now = 0;
    let robotsRequests = 0;
    const client = new PciArticleHttpClient({
      minRequestIntervalMs: 0,
      robotsTtlMs: 10,
      now: () => now,
      fetchFn: async (input) => {
        const url = String(input);
        if (url.endsWith('/robots.txt')) {
          robotsRequests += 1;
          return new Response(
            robotsRequests === 1
              ? 'User-agent: *\nAllow: /noticias/\n'
              : 'User-agent: *\nDisallow: /noticias/\n',
          );
        }
        return new Response('<html></html>');
      },
    });

    await expect(client.fetchArticle(articleUrl)).resolves.toMatchObject({ status: 200 });
    now = 11;
    await expect(client.fetchArticle(articleUrl)).rejects.toMatchObject<ArticleFetchError>({
      code: 'robots_disallowed',
    });
    expect(robotsRequests).toBe(2);
  });

  it('rejects non-public PCI article URLs before a network request', async () => {
    const client = new PciArticleHttpClient({
      fetchFn: async () => {
        throw new Error('não deveria fazer requisição');
      },
    });

    await expect(
      client.fetchArticle('https://www.pciconcursos.com.br/pdf/edital.pdf'),
    ).rejects.toMatchObject<ArticleFetchError>({ code: 'disallowed_url' });
    await expect(
      client.fetchArticle('https://example.org/noticias/edital'),
    ).rejects.toMatchObject<ArticleFetchError>({ code: 'disallowed_url' });
  });

  it('limits concurrent article requests', async () => {
    let activeArticles = 0;
    let maximumActiveArticles = 0;
    const client = new PciArticleHttpClient({
      concurrency: 2,
      minRequestIntervalMs: 0,
      fetchFn: async (input) => {
        const url = String(input);
        if (url.endsWith('/robots.txt')) {
          return new Response(allowedRobots);
        }
        activeArticles += 1;
        maximumActiveArticles = Math.max(maximumActiveArticles, activeArticles);
        await new Promise((resolve) => setTimeout(resolve, 5));
        activeArticles -= 1;
        return new Response('<html></html>');
      },
    });

    await client.fetchArticles([
      'https://www.pciconcursos.com.br/noticias/um',
      'https://www.pciconcursos.com.br/noticias/dois',
      'https://www.pciconcursos.com.br/noticias/tres',
    ]);

    expect(maximumActiveArticles).toBe(2);
  });

  it('shares the concurrency limit across direct fetchArticle calls', async () => {
    let activeArticles = 0;
    let maximumActiveArticles = 0;
    const client = new PciArticleHttpClient({
      concurrency: 2,
      minRequestIntervalMs: 0,
      fetchFn: async (input) => {
        const url = String(input);
        if (url.endsWith('/robots.txt')) {
          return new Response(allowedRobots);
        }
        activeArticles += 1;
        maximumActiveArticles = Math.max(maximumActiveArticles, activeArticles);
        await new Promise((resolve) => setTimeout(resolve, 5));
        activeArticles -= 1;
        return new Response('<html></html>');
      },
    });

    await Promise.all([
      client.fetchArticle('https://www.pciconcursos.com.br/noticias/um'),
      client.fetchArticle('https://www.pciconcursos.com.br/noticias/dois'),
      client.fetchArticle('https://www.pciconcursos.com.br/noticias/tres'),
      client.fetchArticle('https://www.pciconcursos.com.br/noticias/quatro'),
    ]);

    expect(maximumActiveArticles).toBe(2);
  });

  it('waits for the configured courteous interval between requests', async () => {
    const delays: number[] = [];
    const client = new PciArticleHttpClient({
      minRequestIntervalMs: 10_000,
      sleep: async (milliseconds) => {
        delays.push(milliseconds);
      },
      fetchFn: async (input) =>
        String(input).endsWith('/robots.txt')
          ? new Response(allowedRobots)
          : new Response('<html></html>'),
    });

    await client.fetchArticle(articleUrl);

    expect(delays).toHaveLength(1);
    expect(delays[0]).toBeGreaterThan(0);
    expect(delays[0]).toBeLessThanOrEqual(10_000);
  });
});
