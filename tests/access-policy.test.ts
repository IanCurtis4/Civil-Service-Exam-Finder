import { describe, expect, it } from 'vitest';

import { AccessPolicyHttpClient } from '../src/infrastructure/http/access-policy-client.js';
import type { AccessPolicyError } from '../src/infrastructure/http/access-policy-client.js';
import { openDatabase } from '../src/infrastructure/sqlite/database.js';
import { runMigrations } from '../src/infrastructure/sqlite/migrations/index.js';
import { SqliteAccessPolicyAuditRepository } from '../src/infrastructure/sqlite/repositories.js';

function robots(text: string, status = 200): Response {
  return new Response(text, { status, headers: { 'content-type': 'text/plain' } });
}

function page(status = 200, headers: NonNullable<RequestInit['headers']> = {}): Response {
  return new Response('<main></main>', {
    status,
    headers: { 'content-type': 'text/html', ...headers },
  });
}

describe('AccessPolicyHttpClient', () => {
  it('honors specific allow/disallow rules and records the applied rule', async () => {
    const audits: Array<{ rule: string; result: string; url: string }> = [];
    const requested: string[] = [];
    const client = new AccessPolicyHttpClient({
      resolveHostname: async () => ['8.8.8.8'],
      audit: { record: (entry) => audits.push(entry) },
      requestFn: async (url) => {
        requested.push(url.href);
        return url.pathname === '/robots.txt'
          ? robots('User-agent: *\nDisallow: /restrito\nAllow: /publico')
          : page();
      },
    });

    const allowed = await client.request('https://source.example/publico/edital', {
      resourceType: 'listing',
    });
    await allowed.release();

    await expect(
      client.request('https://source.example/restrito/edital', { resourceType: 'detail' }),
    ).rejects.toMatchObject<AccessPolicyError>({ code: 'robots_disallowed' });

    expect(requested).toEqual([
      'https://source.example/robots.txt',
      'https://source.example/publico/edital',
    ]);
    expect(audits).toContainEqual(
      expect.objectContaining({
        url: 'https://source.example/restrito/edital',
        result: 'blocked',
        rule: 'robots.txt:line:2',
      }),
    );
  });

  it('honors wildcard paths and the configured real User-Agent', async () => {
    const requested: string[] = [];
    const client = new AccessPolicyHttpClient({
      userAgent: 'CivilServiceExamFinder/0.1',
      resolveHostname: async () => ['8.8.8.8'],
      requestFn: async (url, _address, init) => {
        requested.push(`${url.pathname}:${new Headers(init.headers).get('user-agent')}`);
        return url.pathname === '/robots.txt'
          ? robots(
              'User-agent: CivilServiceExamFinder\nDisallow: /privado/*\n\nUser-agent: *\nAllow: /',
            )
          : page();
      },
    });

    await expect(
      client.request('https://source.example/privado/arquivo', { resourceType: 'document' }),
    ).rejects.toMatchObject<AccessPolicyError>({ code: 'robots_disallowed' });
    const allowed = await client.request('https://source.example/aberto', {
      resourceType: 'document',
    });
    await allowed.release();

    expect(requested).toEqual([
      '/robots.txt:CivilServiceExamFinder/0.1',
      '/aberto:CivilServiceExamFinder/0.1',
    ]);
  });

  it('re-evaluates robots on every redirect destination', async () => {
    const requested: string[] = [];
    const audits: Array<{ result: string; url: string }> = [];
    const client = new AccessPolicyHttpClient({
      resolveHostname: async () => ['8.8.8.8'],
      audit: { record: (entry) => audits.push(entry) },
      requestFn: async (url) => {
        requested.push(url.href);
        if (url.hostname === 'source.example' && url.pathname === '/robots.txt') {
          return robots('User-agent: *\nAllow: /');
        }
        if (url.hostname === 'destination.example' && url.pathname === '/robots.txt') {
          return robots('User-agent: *\nDisallow: /destino');
        }
        if (url.pathname === '/inicio') {
          return page(302, { location: 'https://destination.example/destino' });
        }
        return page();
      },
    });

    await expect(
      client.request('https://source.example/inicio', { resourceType: 'listing' }),
    ).rejects.toMatchObject<AccessPolicyError>({ code: 'robots_disallowed' });

    expect(requested).toEqual([
      'https://source.example/robots.txt',
      'https://source.example/inicio',
      'https://destination.example/robots.txt',
    ]);
    expect(audits).toContainEqual(
      expect.objectContaining({ url: 'https://source.example/inicio', result: 'redirect' }),
    );
    expect(audits).toContainEqual(
      expect.objectContaining({ url: 'https://destination.example/destino', result: 'blocked' }),
    );
  });

  it('fails conservatively when robots is unavailable and retries instead of caching failure', async () => {
    let robotsRequests = 0;
    const client = new AccessPolicyHttpClient({
      resolveHostname: async () => ['8.8.8.8'],
      requestFn: async (url) => {
        if (url.pathname === '/robots.txt') {
          robotsRequests += 1;
          return robots('temporariamente indisponível', robotsRequests === 1 ? 503 : 200);
        }
        return page();
      },
    });

    await expect(
      client.request('https://source.example/edital', { resourceType: 'listing' }),
    ).rejects.toMatchObject<AccessPolicyError>({ code: 'robots_unavailable' });
    const retry = await client.request('https://source.example/edital', {
      resourceType: 'listing',
    });
    await retry.release();

    expect(robotsRequests).toBe(2);
  });

  it('refreshes an expired policy and applies a changed robots file', async () => {
    let now = 0;
    let robotsRequests = 0;
    const client = new AccessPolicyHttpClient({
      robotsTtlMs: 20,
      now: () => now,
      resolveHostname: async () => ['8.8.8.8'],
      requestFn: async (url) => {
        if (url.pathname === '/robots.txt') {
          robotsRequests += 1;
          return robots(
            robotsRequests === 1 ? 'User-agent: *\nAllow: /' : 'User-agent: *\nDisallow: /',
          );
        }
        return page();
      },
    });

    const first = await client.request('https://source.example/edital', {
      resourceType: 'listing',
    });
    await first.release();
    now = 21;

    await expect(
      client.request('https://source.example/edital', { resourceType: 'listing' }),
    ).rejects.toMatchObject<AccessPolicyError>({ code: 'robots_disallowed' });
    expect(robotsRequests).toBe(2);
  });

  it('persists URL, applied rule, date and result for audit', async () => {
    const connection = openDatabase(':memory:');
    try {
      runMigrations(connection);
      const client = new AccessPolicyHttpClient({
        now: () => Date.parse('2026-08-13T12:00:00.000Z'),
        resolveHostname: async () => ['8.8.8.8'],
        audit: new SqliteAccessPolicyAuditRepository(connection),
        requestFn: async (url) =>
          url.pathname === '/robots.txt' ? robots('User-agent: *\nAllow: /') : page(),
      });

      const result = await client.request('https://source.example/edital', {
        resourceType: 'document',
      });
      await result.release();

      expect(
        connection
          .prepare(
            'SELECT url, rule, result, evaluated_at FROM access_policy_audits ORDER BY evaluated_at',
          )
          .all(),
      ).toEqual([
        {
          url: 'https://source.example/edital',
          rule: 'robots.txt:line:2',
          result: 'allowed',
          evaluated_at: '2026-08-13T12:00:00.000Z',
        },
      ]);
    } finally {
      connection.close();
    }
  });
});
