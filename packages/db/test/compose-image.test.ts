import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { POSTGRES_TEST_IMAGE } from '../src/testing.ts';

describe('test database image', () => {
  it('matches the postgres image used for local development', () => {
    const compose = readFileSync(new URL('../../../docker-compose.yml', import.meta.url), 'utf8');

    expect(compose).toContain(`image: ${POSTGRES_TEST_IMAGE}`);
  });
});
