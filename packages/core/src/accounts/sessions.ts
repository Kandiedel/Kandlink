import { createHash } from 'node:crypto';

import { createSecretToken, digestSecretToken, isSecretToken } from './secret-tokens.ts';

import type { AccountUser, SessionRecord, SessionRepository } from './ports.ts';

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

/** A session as its owner sees it in the list of their devices. */
export interface SessionSummary {
  /**
   * Names the session in forms. Derived from the stored digest, so neither the token nor the
   * database key ever reaches a page.
   */
  readonly handle: string;
  /** The session of the request that asks. */
  readonly current: boolean;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly userAgentLabel: string | null;
}

export interface SessionService {
  start(userId: string, options?: StartSessionOptions): Promise<NewSession>;
  /** `null` for unknown, malformed, idle or expired tokens; expired ones are deleted. */
  resume(token: string): Promise<ActiveSession | null>;
  end(token: string): Promise<void>;
  /** For password changes and "sign out everywhere"; keeps `exceptToken` if given. */
  endAllForUser(userId: string, exceptToken?: string): Promise<void>;
  /** The user's active sessions, the current one first, then the most recently used. */
  list(userId: string, currentToken: string | null): Promise<readonly SessionSummary[]>;
  /**
   * Ends one of the user's own sessions by its handle. `false` when the handle names no
   * active session of this user, or names the current one (signing out does that).
   */
  endOne(userId: string, handle: string, currentToken: string | null): Promise<boolean>;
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
      const { token, digest } = createSecretToken();
      const createdAt = now();
      const expiresAt = new Date(createdAt.getTime() + policy.absoluteLifetimeMs);
      await sessions.create({
        id: digest,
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

    async list(userId, currentToken) {
      const current = currentDigest(currentToken);
      const at = now();
      return (await active(userId, at))
        .map((session) => summarize(session, current))
        .sort(
          (a, b) =>
            Number(b.current) - Number(a.current) ||
            b.lastSeenAt.getTime() - a.lastSeenAt.getTime(),
        );
    },

    async endOne(userId, handle, currentToken) {
      const current = currentDigest(currentToken);
      const session = (await active(userId, now())).find(
        (candidate) => sessionHandle(candidate.id) === handle,
      );
      if (session === undefined || (current !== null && session.id.equals(current))) {
        return false;
      }
      await sessions.delete(session.id);
      return true;
    },
  };

  /** Sessions that `resume` would still accept: neither expired nor idle for too long. */
  async function active(userId: string, at: Date): Promise<readonly SessionRecord[]> {
    const idleSince = at.getTime() - policy.idleTimeoutMs;
    return (await sessions.listForUser(userId, at)).filter(
      (session) => session.lastSeenAt.getTime() > idleSince,
    );
  }
}

function currentDigest(token: string | null): Buffer | null {
  return token !== null && isSessionToken(token) ? digestToken(token) : null;
}

function summarize(session: SessionRecord, current: Buffer | null): SessionSummary {
  return {
    handle: sessionHandle(session.id),
    current: current !== null && session.id.equals(current),
    createdAt: session.createdAt,
    lastSeenAt: session.lastSeenAt,
    userAgentLabel: session.userAgentLabel,
  };
}

/** 128 bits of a second hash: unique enough to tell sessions apart, useless to sign in. */
function sessionHandle(id: Buffer): string {
  return createHash('sha256')
    .update('session-handle:')
    .update(id)
    .digest()
    .subarray(0, 16)
    .toString('base64url');
}

/** Cheap shape check before hashing and asking the database. */
export function isSessionToken(value: string): boolean {
  return isSecretToken(value);
}

function digestToken(token: string): Buffer {
  return digestSecretToken(token);
}
