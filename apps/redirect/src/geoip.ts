import { readFile } from 'node:fs/promises';

import { isCountryCode } from '@kandlink/core';
import { Reader } from 'mmdb-lib';

import type { CountryLookup } from '@kandlink/core';
import type { CountryResponse } from 'mmdb-lib';

export interface CountryDatabase {
  readonly lookup: CountryLookup;
  /** For the startup log: which database is loaded and how current it is. */
  readonly info: { readonly type: string; readonly builtAt: Date };
}

/**
 * Reads a country database in the MaxMind DB format (DB-IP "IP to Country Lite" in
 * production) into memory. A file that is not such a database fails here, at startup.
 * Lookups never fail: an unknown, private or malformed address has no country.
 */
export function createCountryDatabase(file: Buffer): CountryDatabase {
  let reader: Reader<CountryResponse>;
  try {
    reader = new Reader<CountryResponse>(file);
  } catch (error) {
    throw new Error('The GeoIP file is not a database in the MaxMind DB format', {
      cause: error,
    });
  }
  return {
    lookup: (clientAddress) => {
      try {
        const code = reader.get(clientAddress)?.country?.iso_code;
        return isCountryCode(code) ? code : null;
      } catch {
        return null;
      }
    },
    info: { type: reader.metadata.databaseType, builtAt: reader.metadata.buildEpoch },
  };
}

export async function loadCountryDatabase(path: string): Promise<CountryDatabase> {
  let file: Buffer;
  try {
    file = await readFile(path);
  } catch (error) {
    throw new Error('GEOIP_DATABASE_PATH cannot be read', { cause: error });
  }
  return createCountryDatabase(file);
}
