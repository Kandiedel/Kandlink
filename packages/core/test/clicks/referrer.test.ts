import { describe, expect, it } from 'vitest';

import { referrerHost } from '../../src/clicks/index.ts';

describe('referrerHost', () => {
  it('keeps only the host name', () => {
    expect(referrerHost('https://news.example.org/a/b?user=jane#top')).toBe('news.example.org');
    expect(referrerHost('http://Example.COM:8080/')).toBe('example.com');
    expect(referrerHost('https://example.com./')).toBe('example.com');
  });

  it('drops missing, invalid and non-web referrers', () => {
    expect(referrerHost(null)).toBeNull();
    expect(referrerHost('')).toBeNull();
    expect(referrerHost('not a url')).toBeNull();
    expect(referrerHost('android-app://com.example.app/')).toBeNull();
    expect(referrerHost('file:///home/me/page.html')).toBeNull();
  });
});
