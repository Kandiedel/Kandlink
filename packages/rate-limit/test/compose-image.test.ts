import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { VALKEY_TEST_IMAGE } from '../src/testing.ts';

describe('test Valkey image', () => {
  it('matches the valkey image used for local development', () => {
    const compose = readFileSync(new URL('../../../docker-compose.yml', import.meta.url), 'utf8');

    expect(compose).toContain(`image: ${VALKEY_TEST_IMAGE}`);
  });
});
