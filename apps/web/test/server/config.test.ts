import { describe, expect, it } from 'vitest';

import { loadServerConfig } from '../../server/config.ts';
import { testEnv } from '../support/test-app.ts';

describe('loadServerConfig', () => {
  it('listens on all interfaces, port 3000, trusting no proxy by default', () => {
    expect(loadServerConfig(testEnv, { development: false })).toEqual({
      host: '0.0.0.0',
      port: 3000,
      origin: testEnv.APP_ORIGIN,
      trustedHops: 0,
    });
  });

  it('reads HOST, PORT and TRUST_PROXY_HOPS', () => {
    const config = loadServerConfig(
      { ...testEnv, HOST: '::', PORT: '8080', TRUST_PROXY_HOPS: '1' },
      { development: false },
    );
    expect(config).toMatchObject({ host: '::', port: 8080, trustedHops: 1 });
  });

  it('refuses invalid values', () => {
    for (const env of [
      { PORT: 'http' },
      { PORT: '0' },
      { PORT: '70000' },
      { TRUST_PROXY_HOPS: '-1' },
      { TRUST_PROXY_HOPS: '1.5' },
      { TRUST_PROXY_HOPS: '6' },
    ]) {
      expect(() => loadServerConfig({ ...testEnv, ...env }, { development: false })).toThrow(
        /Invalid environment configuration/,
      );
    }
  });

  it('listens on the local APP_ORIGIN in development', () => {
    expect(loadServerConfig(testEnv, { development: true })).toMatchObject({
      host: 'localhost',
      port: 5173,
    });
  });

  it('refuses public or port-less origins in development', () => {
    const production = {
      ...testEnv,
      APP_ORIGIN: 'https://app.example.test',
      SITE_ORIGIN: 'https://example.test',
    };
    expect(() => loadServerConfig(production, { development: true })).toThrow(/localhost/);
    const noPort = { ...testEnv, APP_ORIGIN: 'http://app.brand.localhost' };
    expect(() => loadServerConfig(noPort, { development: true })).toThrow(/port/);
  });
});
