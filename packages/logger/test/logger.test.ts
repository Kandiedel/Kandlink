import { Writable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { anonymizeIp, createLogger, redact, scrubText } from '../src/index.ts';

import type { LogLevel } from '../src/index.ts';

/** Collects every JSON line the logger writes. */
function captureLogger(level: LogLevel = 'info') {
  const lines: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      const parsed: unknown = JSON.parse(chunk.toString());
      if (typeof parsed === 'object' && parsed !== null) {
        lines.push(Object.fromEntries(Object.entries(parsed)));
      }
      callback();
    },
  });
  const logger = createLogger({ service: 'test', level }, destination);
  return { logger, lines };
}

describe('createLogger', () => {
  it('writes structured JSON with service, level and ISO time', () => {
    const { logger, lines } = captureLogger();

    logger.info({ linkId: 42 }, 'link created');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'info',
      service: 'test',
      linkId: 42,
      msg: 'link created',
    });
    expect(lines[0]?.['time']).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('respects the configured level', () => {
    const { logger, lines } = captureLogger('warn');

    logger.info('hidden');
    logger.warn('shown');

    expect(lines.map((line) => line['msg'])).toEqual(['shown']);
  });

  it('redacts secrets, IP addresses and email addresses in log objects', () => {
    const { logger, lines } = captureLogger();

    logger.info({
      user: { email: 'jane@example.com', password: 'hunter2hunter2' },
      req: {
        headers: { authorization: 'Bearer abc', cookie: '__Host-session=xyz' },
        ip: '203.0.113.77',
      },
      apiKey: 'kl_live_123',
      session_id: 's-1',
    });

    // The timestamp is dropped so that its milliseconds (e.g. "…00.773Z") cannot collide
    // with the substrings below; the full IP is checked instead of only its last octet.
    const output = JSON.stringify({ ...lines[0], time: undefined });
    for (const secret of [
      'jane@',
      'hunter2',
      'Bearer abc',
      'xyz',
      'kl_live_123',
      's-1',
      '203.0.113.77',
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(lines[0]).toMatchObject({
      user: { email: '[email]', password: '[REDACTED]' },
      req: { headers: { authorization: '[REDACTED]', cookie: '[REDACTED]' }, ip: '203.0.113.0' },
    });
  });

  it('removes email addresses from messages and format arguments', () => {
    const { logger, lines } = captureLogger();

    logger.info('reset requested for %s by jane@example.com', 'max@example.org');

    expect(lines[0]?.['msg']).toBe('reset requested for [email] by [email]');
  });

  it('serializes errors including their cause without leaking emails', () => {
    const { logger, lines } = captureLogger();
    const cause = new Error('db down');

    logger.error(new Error('could not notify jane@example.com', { cause }), 'failed');

    expect(lines[0]).toMatchObject({
      msg: 'failed',
      err: {
        type: 'Error',
        message: 'could not notify [email]',
        cause: { type: 'Error', message: 'db down' },
      },
    });
    expect(JSON.stringify(lines[0])).not.toContain('jane@');
  });

  it('redacts values in child logger bindings', () => {
    const { logger, lines } = captureLogger();

    logger.child({ sessionId: 'abc', requestId: 'r-1' }).info('request');

    expect(lines[0]).toMatchObject({ sessionId: '[REDACTED]', requestId: 'r-1' });
  });

  it('redacts bindings of nested child loggers', () => {
    const { logger, lines } = captureLogger();

    logger.child({ requestId: 'r-1' }).child({ token: 't-1' }).info('nested');

    expect(lines[0]).toMatchObject({ requestId: 'r-1', token: '[REDACTED]' });
  });
});

describe('redact', () => {
  it('handles circular references and deep nesting', () => {
    const circular: Record<string, unknown> = { name: 'a' };
    circular['self'] = circular;

    expect(redact(circular)).toEqual({ name: 'a', self: '[Circular]' });
    let deep: Record<string, unknown> = { leaf: true };
    for (let level = 0; level < 10; level += 1) {
      deep = { nested: deep };
    }
    expect(JSON.stringify(redact(deep))).toContain('[Truncated]');
  });

  it('keeps null and undefined secret values so that absence stays visible', () => {
    expect(redact({ token: null })).toEqual({ token: null });
  });
});

describe('scrubText', () => {
  it('keeps package versions in stack traces', () => {
    expect(scrubText('at node_modules/.pnpm/pg@8.23.1/node_modules/pg/lib/client.js')).toBe(
      'at node_modules/.pnpm/pg@8.23.1/node_modules/pg/lib/client.js',
    );
    expect(scrubText('mail jane.doe+x@sub.example.co.uk now')).toBe('mail [email] now');
  });
});

describe('anonymizeIp', () => {
  it.each([
    ['203.0.113.77', '203.0.113.0'],
    ['2001:db8:85a3:8d3:1319:8a2e:370:7348', '2001:db8:85a3::'],
    ['2001:db8::1', '2001:db8:0::'],
    ['::ffff:203.0.113.77', '[REDACTED]'],
    ['not-an-ip', '[REDACTED]'],
  ])('%s → %s', (input, expected) => {
    expect(anonymizeIp(input)).toBe(expected);
  });

  it('anonymizes each entry of a forwarded-for list', () => {
    expect(redact({ 'x-forwarded-for': '203.0.113.77, 198.51.100.4' })).toEqual({
      'x-forwarded-for': '203.0.113.0, 198.51.100.0',
    });
  });
});
