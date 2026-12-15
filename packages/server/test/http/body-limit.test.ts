import { describe, expect, it } from 'vitest';

import { createBodyLimit } from '../../src/http/body-limit.ts';

const maxBytes = 1024;
const rejectOversizedBody = createBodyLimit(maxBytes);

function post(headers: Record<string, string>): Request {
  return new Request('http://app.example.test/preferences', { method: 'POST', headers });
}

describe('createBodyLimit', () => {
  it('lets small bodies and bodiless requests through', () => {
    expect(rejectOversizedBody(post({ 'content-length': '120' }))).toBeUndefined();
    expect(rejectOversizedBody(post({ 'content-length': String(maxBytes) }))).toBeUndefined();
    expect(rejectOversizedBody(post({}))).toBeUndefined();
    expect(rejectOversizedBody(new Request('http://app.example.test/'))).toBeUndefined();
  });

  it('refuses bodies above the limit before reading them', () => {
    const response = rejectOversizedBody(post({ 'content-length': String(maxBytes + 1) }));
    expect(response?.status).toBe(413);
    expect(response?.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses bodies of unknown length and malformed lengths', () => {
    expect(rejectOversizedBody(post({ 'transfer-encoding': 'chunked' }))?.status).toBe(411);
    expect(rejectOversizedBody(post({ 'content-length': '-1' }))?.status).toBe(400);
    expect(rejectOversizedBody(post({ 'content-length': '1e9' }))?.status).toBe(400);
    expect(rejectOversizedBody(post({ 'content-length': '9'.repeat(16) }))?.status).toBe(400);
  });

  it('refuses a limit that is not a byte count', () => {
    expect(() => createBodyLimit(-1)).toThrow(RangeError);
    expect(() => createBodyLimit(1.5)).toThrow(RangeError);
  });
});
