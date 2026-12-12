import { describe, expect, it } from 'vitest';

import { maxRequestBodyBytes, rejectOversizedBody } from '../../server/request-limits.ts';

function post(headers: Record<string, string>): Request {
  return new Request('http://app.example.test/preferences', { method: 'POST', headers });
}

describe('rejectOversizedBody', () => {
  it('lets small bodies and bodiless requests through', () => {
    expect(rejectOversizedBody(post({ 'content-length': '120' }))).toBeUndefined();
    expect(
      rejectOversizedBody(post({ 'content-length': String(maxRequestBodyBytes) })),
    ).toBeUndefined();
    expect(rejectOversizedBody(post({}))).toBeUndefined();
    expect(rejectOversizedBody(new Request('http://app.example.test/'))).toBeUndefined();
  });

  it('refuses bodies above the limit before reading them', () => {
    const response = rejectOversizedBody(
      post({ 'content-length': String(maxRequestBodyBytes + 1) }),
    );
    expect(response?.status).toBe(413);
  });

  it('refuses bodies of unknown length and malformed lengths', () => {
    expect(rejectOversizedBody(post({ 'transfer-encoding': 'chunked' }))?.status).toBe(411);
    expect(rejectOversizedBody(post({ 'content-length': '-1' }))?.status).toBe(400);
    expect(rejectOversizedBody(post({ 'content-length': '1e9' }))?.status).toBe(400);
    expect(rejectOversizedBody(post({ 'content-length': '9'.repeat(16) }))?.status).toBe(400);
  });
});
