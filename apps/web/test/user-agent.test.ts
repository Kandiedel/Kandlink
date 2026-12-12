import { describe, expect, it } from 'vitest';

import { userAgentLabel } from '../app/lib/user-agent.server.ts';

describe('userAgentLabel', () => {
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
      'Chrome · Windows',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
      'Edge · Windows',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
      'Safari · iOS',
    ],
    [
      'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
      'Chrome · Android',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0',
      'Firefox · macOS',
    ],
    ['curl/8.17.0', null],
    [null, null],
  ])('describes %j as %j', (userAgent, label) => {
    expect(userAgentLabel(userAgent)).toBe(label);
  });

  it('keeps no versions and ignores oversized headers', () => {
    expect(userAgentLabel('Firefox/146.0 (X11; Linux x86_64)')).toBe('Firefox · Linux');
    expect(userAgentLabel(`Firefox/146.0 ${'x'.repeat(600)}`)).toBeNull();
  });
});
