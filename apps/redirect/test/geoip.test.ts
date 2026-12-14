import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadCountryDatabasePath } from '../src/config.ts';
import { createCountryDatabase, loadCountryDatabase } from '../src/geoip.ts';

import { countryDatabase } from './mmdb.ts';

const file = countryDatabase({
  '203.0.113.0/24': 'DE',
  '198.51.100.0/25': 'AT',
  '2001:db8:1::/48': 'CH',
  '192.0.2.0/24': 'invalid',
});

describe('country database', () => {
  const { lookup, info } = createCountryDatabase(file);

  it('finds the country of IPv4 and IPv6 addresses', () => {
    expect(lookup('203.0.113.7')).toBe('DE');
    expect(lookup('198.51.100.1')).toBe('AT');
    expect(lookup('2001:db8:1:2::1')).toBe('CH');
  });

  it('has no country for addresses outside every network', () => {
    expect(lookup('198.51.100.200')).toBeNull();
    expect(lookup('2001:db8:2::1')).toBeNull();
    expect(lookup('10.0.0.1')).toBeNull();
  });

  it('ignores values that are not two-letter codes', () => {
    expect(lookup('192.0.2.1')).toBeNull();
  });

  it('never fails for malformed addresses', () => {
    expect(lookup('not an address')).toBeNull();
    expect(lookup('')).toBeNull();
  });

  it('describes the loaded database', () => {
    expect(info).toEqual({ type: 'Test-Country', builtAt: new Date(Date.UTC(2026, 11, 1)) });
  });

  it('refuses a file that is not a country database', () => {
    expect(() => createCountryDatabase(Buffer.from('not a database'))).toThrow(
      /not a database in the MaxMind DB format/,
    );
  });
});

describe('loading the country database', () => {
  let directory: string;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'geoip-'));
    await writeFile(join(directory, 'country.mmdb'), file);
  });

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('reads the file at the configured path', async () => {
    const { lookup } = await loadCountryDatabase(join(directory, 'country.mmdb'));
    expect(lookup('203.0.113.7')).toBe('DE');
  });

  it('fails when the file is missing, so the service does not start', async () => {
    await expect(loadCountryDatabase(join(directory, 'missing.mmdb'))).rejects.toThrow(
      'GEOIP_DATABASE_PATH cannot be read',
    );
  });
});

describe('GEOIP_DATABASE_PATH', () => {
  it('is optional', () => {
    expect(loadCountryDatabasePath({})).toBeNull();
    expect(loadCountryDatabasePath({ GEOIP_DATABASE_PATH: ' ' })).toBeNull();
  });

  it('is the path of the database file', () => {
    expect(loadCountryDatabasePath({ GEOIP_DATABASE_PATH: ' /data/country.mmdb ' })).toBe(
      '/data/country.mmdb',
    );
  });
});
