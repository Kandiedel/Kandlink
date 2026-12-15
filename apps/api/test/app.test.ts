import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { clientAddress, setup } from './support.ts';

const problemSchema = z.object({
  type: z.literal('about:blank'),
  title: z.string(),
  status: z.number(),
  detail: z.string(),
  code: z.string(),
});

/** The key with its last character changed: always a different, wrong key. */
function tampered(token: string) {
  return `${token.slice(0, -1)}${token.endsWith('2') ? '3' : '2'}`;
}

async function problem(response: Response) {
  expect(response.headers.get('Content-Type')).toBe('application/problem+json');
  return problemSchema.loose().parse(await response.json());
}

const linkSchema = z.object({
  id: z.string(),
  code: z.string(),
  shortUrl: z.string(),
  targetUrl: z.string(),
  title: z.string().nullable(),
  status: z.enum(['active', 'disabled']),
  state: z.enum(['active', 'disabled', 'expired']),
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
const listSchema = z.object({
  data: z.array(linkSchema.extend({ clicks: z.number() }).strict()),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});

describe('authentication', () => {
  it('asks for a key without one, without asking the rate limiter', async () => {
    const { request, rateLimiter } = await setup();
    const response = await request('/v1/links');
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toBe('Bearer realm="api"');
    expect(await problem(response)).toMatchObject({ status: 401, code: 'unauthorized' });
    expect(rateLimiter.checks).toEqual([]);
  });

  it('refuses malformed headers, unknown and revoked keys alike and counts them', async () => {
    const { request, keyOf, keyService, user, rateLimiter } = await setup();
    const { key, token } = await keyOf('finn');
    await keyService.revoke(user('finn'), key.id);
    const other = await keyOf('finn');

    const attempts = [
      { Authorization: `Basic ${token}` },
      { Authorization: 'Bearer' },
      { Authorization: `Bearer ${token}` },
      { Authorization: `Bearer ${tampered(other.token)}` },
      { Authorization: `Bearer tb_${'a'.repeat(8)}_${'b'.repeat(32)}` },
    ];
    const answers = [];
    for (const headers of attempts) {
      const response = await request('/v1/links', undefined, { headers });
      answers.push([response.status, (await problem(response)).code]);
    }
    expect(answers).toEqual(attempts.map(() => [401, 'unauthorized']));
    // Headers without a key are not failures; the three keys are.
    expect(rateLimiter.checks).toEqual(
      Array.from({ length: 3 }, () => `api-auth-failure-ip ${clientAddress}`),
    );
  });

  it('accepts the scheme in any case', async () => {
    const { request, keyOf } = await setup();
    const { token } = await keyOf('finn');
    const response = await request('/v1/links', undefined, {
      headers: { Authorization: `bearer ${token}` },
    });
    expect(response.status).toBe(200);
  });

  it('stops checking keys from an address with too many failures', async () => {
    const { request, keyOf, rateLimiter, logs } = await setup();
    const { token } = await keyOf('finn');
    rateLimiter.refuse.set('api-auth-failure-ip', {
      allowed: false,
      reason: 'limited',
      retryAfterSeconds: 42,
    });

    const response = await request('/v1/links', token);

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('42');
    expect(await problem(response)).toMatchObject({ code: 'rate_limited' });
    expect(rateLimiter.peeks).toEqual([`api-auth-failure-ip ${clientAddress}`]);
    expect(rateLimiter.checks).toEqual([]);
    expect(logs.find((entry) => entry.message === 'Rate limit refused request')).toMatchObject({
      level: 'warn',
      details: { ip: '203.0.113.0', rule: 'api-auth-failure-ip' },
    });
  });

  it('limits the requests of each key', async () => {
    const { request, keyOf, rateLimiter } = await setup();
    const { key, token } = await keyOf('finn');
    expect((await request('/v1/links', token)).status).toBe(200);
    expect(rateLimiter.checks).toEqual([`api-key ${key.id}`]);

    rateLimiter.refuse.set('api-key', { allowed: false, reason: 'limited', retryAfterSeconds: 7 });
    const limited = await request('/v1/links', token);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('7');

    rateLimiter.refuse.set('api-key', {
      allowed: false,
      reason: 'unavailable',
      retryAfterSeconds: 30,
    });
    const unavailable = await request('/v1/links', token);
    expect(unavailable.status).toBe(503);
    expect(await problem(unavailable)).toMatchObject({ code: 'unavailable' });
  });

  it('notes the last use of a key', async () => {
    const { request, keyOf, keys, now } = await setup();
    const { token } = await keyOf('finn');
    await request('/v1/links', token);
    expect(keys.rows[0]?.lastUsedAt).toEqual(now());
  });

  it('never writes the key into the logs', async () => {
    const { request, keyOf, logs, rateLimiter } = await setup();
    const { token } = await keyOf('finn');
    await request('/v1/links', tampered(token));
    rateLimiter.refuse.set('api-key', { allowed: false, reason: 'limited', retryAfterSeconds: 1 });
    await request('/v1/links', token);
    expect(logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs)).not.toContain(token.slice(12));
    expect(JSON.stringify(logs)).not.toContain(clientAddress);
  });
});

describe('links', () => {
  it('lists only the own links, with clicks and paging', async () => {
    const { request, keyOf, linkService, user, links, advance } = await setup();
    const { token } = await keyOf('finn', 'read');
    const created = [];
    for (const alias of ['first', 'second', 'third']) {
      advance(1000);
      created.push(
        await linkService.create(user('finn'), { targetUrl: 'https://example.org/', alias }),
      );
    }
    await linkService.create(user('mia'), { targetUrl: 'https://example.org/mia', alias: 'mias' });
    links.addClicks(created[0]?.id ?? '', '2026-12-15', 4);

    const response = await request('/v1/links?limit=2&offset=1&sort=oldest', token);

    expect(response.status).toBe(200);
    const body = listSchema.parse(await response.json());
    expect(body).toMatchObject({ total: 3, limit: 2, offset: 1 });
    expect(body.data.map((link) => link.code)).toEqual(['second', 'third']);
    expect(body.data[0]).toEqual({
      id: created[1]?.id,
      code: 'second',
      shortUrl: 'https://short.example/second',
      targetUrl: 'https://example.org/',
      title: null,
      status: 'active',
      state: 'active',
      expiresAt: null,
      createdAt: created[1]?.createdAt.toISOString(),
      updatedAt: created[1]?.updatedAt.toISOString(),
      clicks: 0,
    });

    const all = listSchema.parse(await (await request('/v1/links?sort=clicks', token)).json());
    expect(all.data.map((link) => [link.code, link.clicks])).toEqual([
      ['first', 4],
      ['third', 0],
      ['second', 0],
    ]);
  });

  it('never lists links of other accounts, also not through search', async () => {
    const { request, keyOf, linkService, user } = await setup();
    await linkService.create(user('mia'), { targetUrl: 'https://example.org/', title: 'secret' });
    const { token } = await keyOf('finn');
    const body = listSchema.parse(await (await request('/v1/links?q=secret', token)).json());
    expect(body).toEqual({ data: [], total: 0, limit: 25, offset: 0 });
  });

  it('filters by search and state', async () => {
    const { request, keyOf, linkService, user } = await setup();
    const paused = await linkService.create(user('finn'), {
      targetUrl: 'https://example.org/',
      alias: 'paused',
    });
    await linkService.update(user('finn'), paused.id, { status: 'disabled' });
    await linkService.create(user('finn'), { targetUrl: 'https://example.org/', alias: 'live' });
    const { token } = await keyOf('finn');
    const codes = async (query: string) =>
      listSchema
        .parse(await (await request(`/v1/links?${query}`, token)).json())
        .data.map((link) => link.code);
    expect(await codes('status=disabled')).toEqual(['paused']);
    expect(await codes('q=LIV')).toEqual(['live']);
  });

  it('refuses invalid query parameters and names them', async () => {
    const { request, keyOf } = await setup();
    const { token } = await keyOf('finn');
    const response = await request(
      `/v1/links?limit=101&offset=-1&sort=random&status=gone&q=${'x'.repeat(201)}`,
      token,
    );
    expect(response.status).toBe(400);
    const body = await problem(response);
    expect(body).toMatchObject({ code: 'invalid_query' });
    expect(
      z
        .object({ invalidParams: z.array(z.object({ name: z.string(), reason: z.string() })) })
        .parse(body)
        .invalidParams.map((param) => param.name),
    ).toEqual(['limit', 'offset', 'status', 'sort', 'q']);

    for (const query of [
      'limit=0',
      'limit=1e1',
      'limit=+5',
      'limit= 5',
      'offset=1.5',
      'limit=5&limit=6',
    ]) {
      expect((await request(`/v1/links?${query}`, token)).status, query).toBe(400);
    }
    expect((await request('/v1/links?unknown=1&limit=100', token)).status).toBe(200);
  });

  it('shows one own link and answers 404 for foreign, unknown and malformed IDs alike', async () => {
    const { request, keyOf, linkService, user } = await setup();
    const own = await linkService.create(user('finn'), {
      targetUrl: 'https://example.org/',
      alias: 'mine',
      title: 'Mine',
      expiresAt: new Date(Date.UTC(2026, 11, 20)),
    });
    const foreign = await linkService.create(user('mia'), { targetUrl: 'https://example.org/' });
    const { token } = await keyOf('finn', 'read');

    const response = await request(`/v1/links/${own.id}`, token);
    expect(response.status).toBe(200);
    expect(linkSchema.strict().parse(await response.json())).toMatchObject({
      id: own.id,
      code: 'mine',
      title: 'Mine',
      expiresAt: '2026-12-20T00:00:00.000Z',
    });

    for (const id of [foreign.id, '01a27919-1634-721f-ac65-4b4e73ac09bd', 'not-an-id']) {
      for (const path of [`/v1/links/${id}`, `/v1/links/${id}/stats`]) {
        const missing = await request(path, token);
        expect(missing.status, path).toBe(404);
        expect(await problem(missing)).toMatchObject({ code: 'not_found' });
      }
    }
  });

  it('shows the state of expired and paused links', async () => {
    const { request, keyOf, linkService, user, advance } = await setup();
    const link = await linkService.create(user('finn'), {
      targetUrl: 'https://example.org/',
      expiresAt: new Date(Date.UTC(2026, 11, 15, 13)),
    });
    const { token } = await keyOf('finn');
    advance(2 * 3_600_000);
    const body = linkSchema.parse(await (await request(`/v1/links/${link.id}`, token)).json());
    expect(body).toMatchObject({ status: 'active', state: 'expired' });
  });
});

describe('statistics', () => {
  it('answers the statistics of an own link in the requested range', async () => {
    const { request, keyOf, linkService, user, clicks } = await setup();
    const link = await linkService.create(user('finn'), { targetUrl: 'https://example.org/' });
    clicks.add(
      {
        linkId: link.id,
        clickedAt: new Date(Date.UTC(2026, 11, 15, 10)),
        visitor: 'a',
        referrer: 'news.example',
        deviceType: 'mobile',
      },
      { linkId: link.id, clickedAt: new Date(Date.UTC(2026, 11, 15, 11)), visitor: 'a' },
      { linkId: link.id, clickedAt: new Date(Date.UTC(2026, 11, 1)), visitor: 'b' },
    );
    const { token } = await keyOf('finn', 'read');

    const response = await request(`/v1/links/${link.id}/stats?range=24h`, token);

    expect(response.status).toBe(200);
    const body = z
      .object({
        range: z.string(),
        unit: z.string(),
        clicks: z.number(),
        uniqueVisitors: z.number(),
        buckets: z.array(z.object({ start: z.string(), clicks: z.number() })),
        breakdowns: z.record(
          z.string(),
          z.object({
            top: z.array(z.object({ value: z.string().nullable(), clicks: z.number() })),
            otherClicks: z.number(),
          }),
        ),
      })
      .parse(await response.json());
    expect(body).toMatchObject({ range: '24h', unit: 'hour', clicks: 2, uniqueVisitors: 1 });
    expect(body.buckets).toHaveLength(24);
    expect(Object.keys(body.breakdowns)).toEqual([
      'referrer',
      'country',
      'deviceType',
      'browser',
      'os',
    ]);
    expect(body.breakdowns['referrer']?.top).toEqual([
      { value: 'news.example', clicks: 1 },
      { value: null, clicks: 1 },
    ]);

    const month = await (await request(`/v1/links/${link.id}/stats`, token)).json();
    expect(month).toMatchObject({ range: '30d', clicks: 3 });
  });

  it('refuses an unknown range', async () => {
    const { request, keyOf, linkService, user } = await setup();
    const link = await linkService.create(user('finn'), { targetUrl: 'https://example.org/' });
    const { token } = await keyOf('finn');
    const response = await request(`/v1/links/${link.id}/stats?range=1y`, token);
    expect(response.status).toBe(400);
    expect(await problem(response)).toMatchObject({ code: 'invalid_query' });
  });
});

describe('HTTP', () => {
  it('sends the security headers and no CORS headers, also on errors', async () => {
    const { request, keyOf } = await setup();
    const { token } = await keyOf('finn');
    for (const response of [
      await request('/v1/links', token, { headers: { Origin: 'https://evil.example' } }),
      await request('/v1/links'),
      await request('/nothing'),
    ]) {
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
      expect(response.headers.get('Strict-Transport-Security')).toContain('max-age=63072000');
      expect(
        [...response.headers.keys()].filter((name) => name.startsWith('access-control')),
      ).toEqual([]);
    }
  });

  it('answers preflight requests without allowing anything', async () => {
    const { request } = await setup();
    const response = await request('/v1/links', undefined, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' },
    });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(response.status).toBe(401);
  });

  it('answers 405 with the allowed methods for a known path', async () => {
    const { request, keyOf, linkService, user } = await setup();
    const link = await linkService.create(user('finn'), { targetUrl: 'https://example.org/' });
    const { token } = await keyOf('finn');
    const response = await request(`/v1/links/${link.id}/stats`, token, { method: 'DELETE' });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET, HEAD');
    expect(await problem(response)).toMatchObject({ code: 'method_not_allowed' });
  });

  it('answers 404 as a problem for unknown paths', async () => {
    const { request, keyOf } = await setup();
    const { token } = await keyOf('finn');
    for (const path of ['/', '/v1/unknown', '/v2/links']) {
      const response = await request(path, path.startsWith('/v1') ? token : undefined);
      expect(response.status, path).toBe(404);
      expect(await problem(response)).toMatchObject({ code: 'not_found' });
    }
  });

  it('answers 500 without details when something fails, and logs it', async () => {
    const { request, keyOf, links, logs } = await setup();
    const { token } = await keyOf('finn');
    links.pageOwned = () => Promise.reject(new Error('database down'));
    const response = await request('/v1/links', token);
    expect(response.status).toBe(500);
    const body = await problem(response);
    expect(JSON.stringify(body)).not.toContain('database');
    expect(logs).toContainEqual(expect.objectContaining({ level: 'error' }));
  });
});
