import { createHash, randomInt } from 'node:crypto';

import { ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { codeAlphabet } from '../links/codes.ts';

import type { MailQueue } from '../mail/ports.ts';
import type { AccountUser } from './ports.ts';
import type { Locale } from '@kandlink/i18n';

/**
 * Personal API keys. A key reads `<prefix>_<id>_<secret>`: the prefix from the site config
 * makes keys recognizable (secret scanners, support), the 8-character ID names the key in
 * lists without revealing it, and the 32-character secret (about 186 bits) makes it
 * unguessable. Storage keeps the visible part and a SHA-256 digest of the whole key: a key
 * has full entropy, so a fast hash is enough, and a database leak hands out no usable key.
 */

export type ApiKeyScope = 'read' | 'write';

/** What a key may do: read only, or read and write (writing includes reading). */
export type ApiKeyAccess = 'read' | 'readWrite';

export interface ApiKey {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  /** The visible part, e.g. `kl_AbCd2345`; unique. */
  readonly prefix: string;
  readonly scopes: readonly ApiKeyScope[];
  readonly lastUsedAt: Date | null;
  readonly createdAt: Date;
  readonly revokedAt: Date | null;
}

export interface NewApiKey {
  readonly userId: string;
  readonly name: string;
  readonly prefix: string;
  /** SHA-256 digest of the whole key. */
  readonly keyHash: Buffer;
  readonly scopes: readonly ApiKeyScope[];
}

export type CreateApiKeyResult =
  | { readonly created: true; readonly key: ApiKey }
  | { readonly created: false; readonly reason: 'limitReached' | 'prefixTaken' };

export interface ApiKeyRepository {
  /**
   * Stores the key unless the user already has `maxActive` active keys; the count and the
   * insert happen under a lock of the account, so parallel requests cannot pass the limit.
   * A visible part that is taken already is reported, not thrown.
   */
  create(key: NewApiKey, maxActive: number): Promise<CreateApiKeyResult>;
  /** The user's keys that are not revoked, newest first. */
  listActive(userId: string): Promise<readonly ApiKey[]>;
  /** Revokes an active key of the user. `false` for keys of others, unknown or revoked ones. */
  revokeOwned(userId: string, id: string, now: Date): Promise<boolean>;
}

export const apiKeyNameMaxLength = 100;
export const defaultMaxActiveApiKeys = 10;
const keyIdLength = 8;
const keySecretLength = 32;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A collision of two random 8-character IDs is very unlikely; three tries are plenty. */
const createAttempts = 3;

export type ApiKeyNameError = 'apiKey.nameRequired' | 'apiKey.nameTooLong';

export type CreateApiKeyFieldErrors = Partial<{
  name: readonly ApiKeyNameError[];
  keys: readonly 'apiKey.limitReached'[];
}>;

export interface CreateApiKeyInput {
  readonly name: string;
  readonly access: ApiKeyAccess;
  /** Language of the notice mail. */
  readonly locale: Locale;
}

export interface CreatedApiKey {
  readonly key: ApiKey;
  /** The whole key. Shown once and never stored. */
  readonly token: string;
}

export interface ApiKeyServiceOptions {
  readonly keys: ApiKeyRepository;
  readonly mail: MailQueue;
  /** `brand.apiKeyPrefix` of the site config. */
  readonly prefix: string;
  readonly maxActiveKeys?: number;
  readonly now?: () => Date;
  /** Picks an index below `size`; replaceable in tests to force collisions. */
  readonly randomIndex?: (size: number) => number;
}

export interface ApiKeyService {
  list(user: AccountUser): Promise<readonly ApiKey[]>;
  /**
   * Creates a key for a user with a confirmed address and sends a notice to the address.
   * Throws `ForbiddenError` for an unconfirmed address and `ValidationError` with
   * `CreateApiKeyFieldErrors`.
   */
  create(user: AccountUser, input: CreateApiKeyInput): Promise<CreatedApiKey>;
  /** Throws `NotFoundError` for keys that are not the user's, unknown or already revoked. */
  revoke(user: AccountUser, id: string): Promise<void>;
}

export function createApiKeyService({
  keys,
  mail,
  prefix,
  maxActiveKeys = defaultMaxActiveApiKeys,
  now = () => new Date(),
  randomIndex = randomInt,
}: ApiKeyServiceOptions): ApiKeyService {
  const randomPart = (length: number) => {
    let part = '';
    for (let position = 0; position < length; position++) {
      part += codeAlphabet.charAt(randomIndex(codeAlphabet.length));
    }
    return part;
  };

  return {
    list: (user) => keys.listActive(user.id),

    async create(user, { name, access, locale }) {
      if (user.emailVerifiedAt === null) {
        throw new ForbiddenError();
      }
      const trimmed = name.trim();
      // eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points are what a reader counts
      const nameLength = [...trimmed].length;
      if (nameLength === 0 || nameLength > apiKeyNameMaxLength) {
        throw new ValidationError({
          name: [nameLength === 0 ? 'apiKey.nameRequired' : 'apiKey.nameTooLong'],
        });
      }
      const scopes: readonly ApiKeyScope[] = access === 'read' ? ['read'] : ['read', 'write'];
      for (let attempt = 0; attempt < createAttempts; attempt++) {
        const visible = `${prefix}_${randomPart(keyIdLength)}`;
        const token = `${visible}_${randomPart(keySecretLength)}`;
        const result = await keys.create(
          { userId: user.id, name: trimmed, prefix: visible, keyHash: digestApiKey(token), scopes },
          maxActiveKeys,
        );
        if (result.created) {
          await mail.enqueue({ kind: 'api_key_created', userId: user.id, locale });
          return { key: result.key, token };
        }
        if (result.reason === 'limitReached') {
          throw new ValidationError({ keys: ['apiKey.limitReached'] });
        }
      }
      throw new Error('No free API key ID after several attempts');
    },

    async revoke(user, id) {
      // A malformed ID would make storage throw instead of finding nothing.
      if (!uuidPattern.test(id) || !(await keys.revokeOwned(user.id, id, now()))) {
        throw new NotFoundError('apiKey');
      }
    },
  };
}

export function digestApiKey(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}
