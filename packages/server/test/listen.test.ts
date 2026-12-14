import { describe, expect, it } from 'vitest';

import { loadListenConfig } from '../src/listen.ts';

const options = {
  origin: 'http://go.example.localhost:5176',
  originVariable: 'SHORT_LINK_ORIGIN',
  development: false,
};

describe('loadListenConfig', () => {
  it('listens on all interfaces, port 3000, trusting no proxy by default', () => {
    expect(loadListenConfig({}, options)).toEqual({
      host: '0.0.0.0',
      port: 3000,
      origin: options.origin,
      trustedHops: 0,
    });
  });

  it('reads HOST, PORT and TRUST_PROXY_HOPS', () => {
    expect(
      loadListenConfig({ HOST: '::', PORT: '8080', TRUST_PROXY_HOPS: '1' }, options),
    ).toMatchObject({ host: '::', port: 8080, trustedHops: 1 });
  });

  it.each([
    { PORT: 'http' },
    { PORT: '0' },
    { PORT: '70000' },
    { TRUST_PROXY_HOPS: '-1' },
    { TRUST_PROXY_HOPS: '1.5' },
    { TRUST_PROXY_HOPS: '6' },
  ])('refuses %o', (env) => {
    expect(() => loadListenConfig(env, options)).toThrow(/Invalid environment configuration/);
  });

  it('listens on the local origin in development', () => {
    expect(loadListenConfig({}, { ...options, development: true })).toMatchObject({
      host: 'localhost',
      port: 5176,
    });
  });

  it('refuses public or port-less origins in development, naming the variable', () => {
    const development = { ...options, development: true };
    expect(() =>
      loadListenConfig({}, { ...development, origin: 'https://go.example.test' }),
    ).toThrow(/SHORT_LINK_ORIGIN must use localhost/);
    expect(() =>
      loadListenConfig({}, { ...development, origin: 'http://go.example.localhost' }),
    ).toThrow(/SHORT_LINK_ORIGIN must include a port/);
  });
});
