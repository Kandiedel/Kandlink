import { createHash } from 'node:crypto';

import { normalizePassword } from './password.ts';

/** Checks whether a password appeared in a known data breach. */
export interface BreachedPasswordCheck {
  isBreached(password: string): Promise<boolean>;
}

/** For environments that switch the check off (`PASSWORD_BREACH_CHECK=off`) and for tests. */
export const noBreachedPasswordCheck: BreachedPasswordCheck = {
  isBreached: () => Promise.resolve(false),
};

export interface PwnedPasswordsOptions {
  /** Called when the service cannot be asked; the password is then accepted. */
  readonly onUnavailable: (error: unknown) => void;
  readonly fetch?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
}

const rangeEndpoint = 'https://api.pwnedpasswords.com/range/';
const defaultTimeoutMs = 2_000;
const suffixLinePattern = /^([0-9A-F]{35}):(\d+)$/;

/**
 * Have I Been Pwned "Pwned Passwords" with k-anonymity: only the first 5 hex characters of
 * the password's SHA-1 leave the server, and the response is padded with fake entries, so
 * neither the service nor an observer of the response size learns the password.
 *
 * Fails open: when the service is slow or unreachable, the password is accepted and the
 * outage is reported, because a third-party outage must not block all sign-ups.
 */
export function createPwnedPasswordsCheck({
  onUnavailable,
  fetch = globalThis.fetch,
  timeoutMs = defaultTimeoutMs,
}: PwnedPasswordsOptions): BreachedPasswordCheck {
  return {
    async isBreached(password) {
      const digest = createHash('sha1')
        .update(normalizePassword(password))
        .digest('hex')
        .toUpperCase();
      const prefix = digest.slice(0, 5);
      const suffix = digest.slice(5);
      try {
        const response = await fetch(`${rangeEndpoint}${prefix}`, {
          headers: { 'Add-Padding': 'true' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
          throw new Error(`Pwned Passwords answered ${String(response.status)}`);
        }
        return containsSuffix(await response.text(), suffix);
      } catch (error) {
        onUnavailable(error);
        return false;
      }
    },
  };
}

/** Padding entries have a count of 0 and never match a real breach. */
function containsSuffix(body: string, suffix: string): boolean {
  for (const line of body.split('\n')) {
    const match = suffixLinePattern.exec(line.trim());
    if (match?.[1] === suffix && Number(match[2]) > 0) {
      return true;
    }
  }
  return false;
}
