import { randomUUID } from 'node:crypto';

import { validate } from '@readme/openapi-parser';
import { describe, expect, it } from 'vitest';

import { apiOperations, createOpenApiDocument } from '../src/openapi.ts';
import { setup } from './support.ts';

import type { APIDocument } from '@readme/openapi-parser';

const document = createOpenApiDocument({ title: 'Test API', serverUrl: 'https://api.example' });

function isApiDocument(value: unknown): value is APIDocument {
  return typeof value === 'object' && value !== null && 'openapi' in value;
}

/** `/v1/links/{id}` with an ID that belongs to nobody. */
const concrete = (path: string) => path.replace('{id}', randomUUID());

describe('OpenAPI document', () => {
  it('is a valid OpenAPI 3.1 document whose references all resolve', async () => {
    // As a client reads it; the parser also resolves references in place.
    const served: unknown = JSON.parse(JSON.stringify(document));
    if (!isApiDocument(served)) {
      throw new Error('not an OpenAPI document');
    }
    const result = await validate(served);
    expect(result.valid ? [] : result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('describes exactly the routes of the app', async () => {
    const { app } = await setup();
    // One entry per handler: a route with middleware appears several times.
    const routes = new Set(
      app.routes
        .filter((route) => route.method !== 'ALL')
        .map((route) => `${route.method} ${route.path.replace(/:(\w+)/g, '{$1}')}`),
    );
    const described = Object.entries(document.paths).flatMap(([path, operations]) =>
      Object.keys(operations).map((method) => `${method.toUpperCase()} ${path}`),
    );
    expect(described.toSorted()).toEqual([...routes].toSorted());
  });

  it('is served without a key', async () => {
    const { request } = await setup();
    const response = await request('/v1/openapi.json');
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/json');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual(document);
  });

  it('names the key every other endpoint needs, and its scope', async () => {
    const { request, keyOf } = await setup();
    const { token } = await keyOf('finn', 'read');
    for (const operation of apiOperations.filter(({ scope }) => scope !== null)) {
      const path = concrete(operation.path);
      const method = operation.method.toUpperCase();
      const label = `${method} ${operation.path}`;

      const anonymous = await request(path, undefined, { method });
      expect(anonymous.status, label).toBe(401);

      const readOnly = await request(path, token, { method });
      if (operation.scope === 'write') {
        expect(readOnly.status, label).toBe(403);
        expect(readOnly.headers.get('WWW-Authenticate'), label).toContain('scope="write"');
      } else {
        expect([401, 403], label).not.toContain(readOnly.status);
      }
    }
  });

  it('lists every error answer an operation can give with its status', () => {
    for (const operation of apiOperations) {
      const responses = Object.keys(
        document.paths[operation.path]?.[operation.method]?.['responses'] ?? {},
      );
      const expected = [
        String(operation.success.status),
        ...(operation.scope === null ? [] : ['401', '429', '503']),
        ...(operation.scope === 'write' ? ['403'] : []),
        ...(operation.path.includes('{id}') ? ['404'] : []),
        ...(operation.requestBody === undefined ? [] : ['400', '413', '415', '422']),
      ];
      expect(responses, operation.operationId).toEqual(expect.arrayContaining(expected));
    }
  });
});
