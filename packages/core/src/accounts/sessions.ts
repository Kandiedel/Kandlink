import { createHash, randomBytes } from 'node:crypto';

import type { AccountUser, SessionRepository } from './ports.ts';

/**
 * Server-side sessions. The visitor's cookie holds a random 256-bit token; the database
 * stores only its SHA-256 digest, so a database leak does not hand out valid sessions.
 * A session ends after `idleTimeoutMs` without use or after `absoluteLifetimeMs`, whichever
 * comes first.
 */

export interface SessionPolicy {
  readonly idleTimeoutMs: number;
  readonly absoluteLifetimeMs: number;
  /**
   * Activity is written at most this often, not on every request. The idle timeout can
   * therefore end a session up to this much later than exact tracking would.
   */
  readonly touchIntervalMs: number;
}

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

export const defaultSessionPolicy: SessionPolicy = {
  idleTimeoutMs: 7 * dayMs,
  absoluteLifetimeMs: 30 * dayMs,
  touchIntervalMs: 5 * minuteMs,
};

const tokenBytes = 32;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export interface NewSession {
  /** Goes into the cookie and nowhere else. */
  readonly token: string;
  readonly expiresAt: Date;
}

export interface ActiveSession {
  readonly user: AccountUser;
  /** End of the absolute lifetime. */
  readonly expiresAt: Date;
}

export interface StartSessionOptions {
  /** Coarse device description for the session list, e.g. "Firefox · Windows". */
  readonly userAgentLabel?: string | null;
  /**
   * The token the visitor had before signing in. It is ended, so a token that was planted
   * or observed before the sign-in never becomes an authenticated session (fixation).
   */
  readonly replaces?: string | undefined;
}

export interface SessionService {
  start(userId: string, options?: StartSessionOptions): Promise<NewSession>;
  /** `null` for unknown, malformed, idle or expired tokens; expired ones are deleted. */
  resume(token: string): Promise<ActiveSession | null>;
  end(token: string): Promise<void>;
  /** For password changes and "sign out everywhere"; keeps `exceptToken` if given. */
  endAllForUser(userId: string, exceptToken?: string): Promise<void>;
}

export interface SessionServiceOptions {
  readonly sessions: SessionRepository;
  readonly policy?: SessionPolicy;
  readonly now?: () => Date;
}

export function createSessionService({
  sessions,
  policy = defaultSessionPolicy,
  now = () => new Date(),
}: SessionServiceOptions): SessionService {
  return {
    async start(userId, { userAgentLabel = null, replaces } = {}) {
      if (replaces !== undefined && isSessionToken(replaces)) {
        await sessions.delete(digestToken(replaces));
      }
      const token = randomBytes(tokenBytes).toString('base64url');
      const createdAt = now();
      const expiresAt = new Date(createdAt.getTime() + policy.absoluteLifetimeMs);
      await sessions.create({
        id: digestToken(token),
        userId,
        createdAt,
        lastSeenAt: createdAt,
        expiresAt,
        userAgentLabel,
      });
      return { token, expiresAt };
    },

    async resume(token) {
      if (!isSessionToken(token)) {
        return null;
      }
      const id = digestToken(token);
      const found = await sessions.findWithUser(id);
      if (found === null) {
        return null;
      }
      const current = now().getTime();
      const { session, user } = found;
      const idleSince = current - session.lastSeenAt.getTime();
      if (current >= session.expiresAt.getTime() || idleSince >= policy.idleTimeoutMs) {
        await sessions.delete(id);
        return null;
      }
      if (idleSince >= policy.touchIntervalMs) {
        await sessions.touch(id, new Date(current));
      }
      return { user, expiresAt: session.expiresAt };
    },

    async end(token) {
      if (isSessionToken(token)) {
        await sessions.delete(digestToken(token));
      }
    },

    async endAllForUser(userId, exceptToken) {
      const except =
        exceptToken !== undefined && isSessionToken(exceptToken)
          ? digestToken(exceptToken)
          : undefined;
      await sessions.deleteAllForUser(userId, except);
    },
  };
}

/** Cheap shape check before hashing and asking the database. */
export function isSessionToken(value: string): boolean {
  return tokenPattern.test(value);
}

function digestToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}
