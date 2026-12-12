import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Password hashing with Argon2id from `node:crypto` (OpenSSL), so no native dependency is
 * needed. Hashes are stored as PHC strings, which carry their own parameters: raising the
 * parameters later only affects new hashes, and `verifyPassword` reports old ones for
 * rehashing at the next login.
 */

export interface Argon2Parameters {
  /** Memory in KiB. */
  readonly memory: number;
  /** Iterations. */
  readonly passes: number;
  readonly parallelism: number;
}

/** OWASP Password Storage Cheat Sheet: m=19 MiB, t=2, p=1 (equivalent to its other options). */
export const defaultArgon2Parameters: Argon2Parameters = {
  memory: 19 * 1024,
  passes: 2,
  parallelism: 1,
};

const saltBytes = 16;
const hashBytes = 32;
const argon2Version = 19;

/** Upper bounds when reading stored hashes, so a tampered row cannot exhaust the server. */
const parameterLimits = { memory: 256 * 1024, passes: 10, parallelism: 8 } as const;

const phcPattern =
  /^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]{11,})\$([A-Za-z0-9+/]{43})$/;

interface ParsedHash {
  readonly parameters: Argon2Parameters;
  readonly salt: Buffer;
  readonly hash: Buffer;
}

/**
 * Unicode passwords can be typed as different code point sequences on different devices
 * (e.g. a precomposed "ä" or "a" plus a combining mark). NFKC makes them equal before
 * hashing and length checks, as NIST SP 800-63B recommends.
 */
export function normalizePassword(password: string): string {
  return password.normalize('NFKC');
}

export async function hashPassword(
  password: string,
  parameters: Argon2Parameters = defaultArgon2Parameters,
): Promise<string> {
  const salt = randomBytes(saltBytes);
  const hash = await deriveKey(normalizePassword(password), salt, parameters, hashBytes);
  return formatPhc({ parameters, salt, hash });
}

export interface PasswordVerification {
  readonly valid: boolean;
  /** The stored hash uses other parameters than the current ones; store a new hash. */
  readonly needsRehash: boolean;
}

/**
 * Compares in constant time. A stored value that is not a valid Argon2id PHC string never
 * matches, so accounts without a usable password cannot be signed into.
 */
export async function verifyPassword(
  storedHash: string,
  password: string,
  currentParameters: Argon2Parameters = defaultArgon2Parameters,
): Promise<PasswordVerification> {
  const parsed = parsePhc(storedHash);
  if (parsed === undefined) {
    return { valid: false, needsRehash: false };
  }
  const candidate = await deriveKey(
    normalizePassword(password),
    parsed.salt,
    parsed.parameters,
    parsed.hash.length,
  );
  const valid = timingSafeEqual(candidate, parsed.hash);
  return { valid, needsRehash: valid && !sameParameters(parsed.parameters, currentParameters) };
}

let dummyHash: Promise<string> | undefined;

/**
 * Spends the same time as checking a real password. Used when the account does not exist,
 * so the response time does not reveal whether it does.
 */
export async function verifyDummyPassword(
  password: string,
  parameters: Argon2Parameters = defaultArgon2Parameters,
): Promise<void> {
  dummyHash ??= hashPassword(randomBytes(16).toString('base64url'), parameters);
  await verifyPassword(await dummyHash, password, parameters);
}

function deriveKey(
  message: string,
  nonce: Buffer,
  parameters: Argon2Parameters,
  tagLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message,
        nonce,
        parallelism: parameters.parallelism,
        tagLength,
        memory: parameters.memory,
        passes: parameters.passes,
      },
      (error, derivedKey) => {
        if (error === null) {
          resolve(derivedKey);
        } else {
          reject(error);
        }
      },
    );
  });
}

function formatPhc({ parameters, salt, hash }: ParsedHash): string {
  const { memory, passes, parallelism } = parameters;
  return (
    `$argon2id$v=${String(argon2Version)}` +
    `$m=${String(memory)},t=${String(passes)},p=${String(parallelism)}` +
    `$${toPhcBase64(salt)}$${toPhcBase64(hash)}`
  );
}

function parsePhc(value: string): ParsedHash | undefined {
  const match = phcPattern.exec(value);
  if (match === null) {
    return undefined;
  }
  const [, version, memory, passes, parallelism, salt, hash] = match;
  const parameters = {
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
  };
  const withinLimits =
    Number(version) === argon2Version &&
    parameters.memory >= 8 * parameters.parallelism &&
    parameters.memory <= parameterLimits.memory &&
    parameters.passes >= 1 &&
    parameters.passes <= parameterLimits.passes &&
    parameters.parallelism >= 1 &&
    parameters.parallelism <= parameterLimits.parallelism;
  if (!withinLimits || salt === undefined || hash === undefined) {
    return undefined;
  }
  return { parameters, salt: Buffer.from(salt, 'base64'), hash: Buffer.from(hash, 'base64') };
}

/** The PHC format uses standard base64 without padding. */
function toPhcBase64(bytes: Buffer): string {
  return bytes.toString('base64').replace(/=+$/, '');
}

function sameParameters(a: Argon2Parameters, b: Argon2Parameters): boolean {
  return a.memory === b.memory && a.passes === b.passes && a.parallelism === b.parallelism;
}
