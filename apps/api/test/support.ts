import {
  createApiKeyAuthenticator,
  createApiKeyService,
  createLinkService,
  createLinkStatisticsService,
} from '@kandlink/core';
import {
  InMemoryApiKeys,
  InMemoryClickStatistics,
  InMemoryLinks,
  InMemoryUsers,
  RecordingMailQueue,
} from '@kandlink/core/testing';

import { createApiApp } from '../src/app.ts';
import { createOpenApiDocument } from '../src/openapi.ts';

import type { AccountUser, ApiKeyAccess } from '@kandlink/core';
import type { RateLimitDecision, RateLimitRule } from '@kandlink/rate-limit';

export const clientAddress = '203.0.113.9';

/** Records every check and peek; `refuse` makes a rule answer like Valkey would. */
export class FakeRateLimiter {
  readonly checks: string[] = [];
  readonly peeks: string[] = [];
  refuse = new Map<string, RateLimitDecision>();

  check(rule: RateLimitRule, subject: string): Promise<RateLimitDecision> {
    this.checks.push(`${rule.name} ${subject}`);
    return Promise.resolve(this.refuse.get(rule.name) ?? { allowed: true, remaining: 1 });
  }

  peek(rule: RateLimitRule, subject: string): Promise<RateLimitDecision> {
    this.peeks.push(`${rule.name} ${subject}`);
    return Promise.resolve(this.refuse.get(rule.name) ?? { allowed: true, remaining: 1 });
  }
}

export async function setup() {
  let clock = Date.UTC(2026, 11, 15, 12);
  const now = () => new Date(clock);
  const users = new InMemoryUsers();
  for (const username of ['finn', 'mia']) {
    await users.create({ email: `${username}@example.com`, username, passwordHash: '!' });
  }
  for (const row of users.rows) {
    users.confirmEmail(row.id, now());
  }
  const user = (username: string): AccountUser => {
    const found = users.byId(users.rows.find((row) => row.username === username)?.id ?? '');
    if (found === undefined) {
      throw new Error(`no user ${username}`);
    }
    return found;
  };

  const keys = new InMemoryApiKeys(now, users);
  const keyService = createApiKeyService({
    keys,
    mail: new RecordingMailQueue(),
    prefix: 'tb',
    now,
  });
  const links = new InMemoryLinks(now);
  const linkService = createLinkService({
    links,
    listedDomains: links,
    policy: { ownHostnames: ['short.example'], blockedDomains: [] },
    now,
  });
  const clicks = new InMemoryClickStatistics(links);
  const rateLimiter = new FakeRateLimiter();
  const logs: { level: string; details: object; message: string }[] = [];
  const log = (level: string) => (details: object, message: string) => {
    logs.push({ level, details, message });
  };

  const app = createApiApp({
    authenticator: createApiKeyAuthenticator({ keys, prefix: 'tb', now }),
    links: linkService,
    statistics: createLinkStatisticsService({ links: linkService, statistics: clicks, now }),
    rateLimiter,
    linkCreationLimiter: rateLimiter,
    shortUrl: (code) => `https://short.example/${code}`,
    openApiDocument: createOpenApiDocument({ title: 'Test API', serverUrl: 'https://api.example' }),
    https: true,
    logger: { info: log('info'), warn: log('warn'), error: log('error') },
    now,
  });

  /** A key of the user; `readWrite` by default. */
  const keyOf = async (username: string, access: ApiKeyAccess = 'readWrite') => {
    const { key, token } = await keyService.create(user(username), {
      name: 'Test',
      access,
      locale: 'en',
    });
    return { key, token };
  };

  const request = (
    path: string,
    token?: string,
    {
      headers = {},
      ...init
    }: Omit<RequestInit, 'headers'> & {
      headers?: Record<string, string>;
    } = {},
  ) =>
    app.request(
      `https://api.example${path}`,
      {
        ...init,
        headers: {
          ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
          ...headers,
        },
      },
      { clientAddress },
    );

  const advance = (ms: number) => {
    clock += ms;
  };

  return {
    app,
    users,
    user,
    keys,
    keyService,
    links,
    linkService,
    clicks,
    rateLimiter,
    logs,
    keyOf,
    request,
    now,
    advance,
  };
}
