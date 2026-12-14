import { describe, expect, it } from 'vitest';

import { parseUserAgent } from '../../src/clicks/index.ts';

const agents = {
  chromeWindows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edgeWindows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  safariMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  chromeIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsungAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  chromeAndroidTablet:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safariIpad:
    'Mozilla/5.0 (iPad; CPU OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.7 Mobile/15E148 Safari/604.1',
  operaWindows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/116.0.0.0',
  chromeOs:
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

describe('parseUserAgent', () => {
  it.each([
    ['chromeWindows', 'desktop', 'Chrome', 'Windows'],
    ['edgeWindows', 'desktop', 'Edge', 'Windows'],
    ['operaWindows', 'desktop', 'Opera', 'Windows'],
    ['firefoxLinux', 'desktop', 'Firefox', 'Linux'],
    ['safariMac', 'desktop', 'Safari', 'macOS'],
    ['chromeOs', 'desktop', 'Chrome', 'ChromeOS'],
    ['safariIphone', 'mobile', 'Safari', 'iOS'],
    ['chromeIphone', 'mobile', 'Chrome', 'iOS'],
    ['chromeAndroid', 'mobile', 'Chrome', 'Android'],
    ['samsungAndroid', 'mobile', 'Samsung Internet', 'Android'],
    ['chromeAndroidTablet', 'tablet', 'Chrome', 'Android'],
    ['safariIpad', 'tablet', 'Safari', 'iOS'],
  ] as const)('recognizes %s', (name, deviceType, browser, os) => {
    expect(parseUserAgent(agents[name])).toEqual({ deviceType, browser, os });
  });

  it('answers "other" and unknown for missing, unknown and oversized user agents', () => {
    const unknown = { deviceType: 'other', browser: null, os: null };
    expect(parseUserAgent(null)).toEqual(unknown);
    expect(parseUserAgent('')).toEqual(unknown);
    expect(parseUserAgent('curl/8.11.0')).toEqual(unknown);
    expect(parseUserAgent(`${agents.chromeWindows} ${'x'.repeat(600)}`)).toEqual(unknown);
  });
});
