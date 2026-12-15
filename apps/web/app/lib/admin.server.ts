// The moderation rules of @kandlink/core stay on the server, like the link rules.
import { isDomainError, linkBlockReasons, toPublicError } from '@kandlink/core';

import { siteConfig } from './config.server.ts';
import { requestError } from './request-error.server.ts';
import { requireUser } from './session.server.ts';

import type { AccountUser, LinkBlockReason } from '@kandlink/core';
import type { RouterContextProvider } from 'react-router';

export {
  isDomainError,
  linkBlockReasons,
  moderationConflicts,
  moderationNoteMaxLength,
} from '@kandlink/core';

/**
 * The signed-in admin. Everyone else gets the not-found page, exactly like an address that
 * does not exist, so the admin area does not reveal itself.
 */
export function requireAdmin(
  request: Request,
  context: Readonly<RouterContextProvider>,
): AccountUser {
  const user = requireUser(request, context);
  if (user.role !== 'admin') {
    throw requestError(request, 404);
  }
  return user;
}

/**
 * The code in what an admin typed: the code itself, or the short link with or without its
 * scheme (`https://short.example/abc`, `short.example/abc`). `null` when nothing is left.
 */
export function codeFromInput(input: string): string | null {
  const trimmed = input.trim();
  const host = siteConfig.hosts.shortLink.toLowerCase();
  const withoutScheme = trimmed.replace(/^https?:\/\//i, '');
  const withoutHost = withoutScheme.toLowerCase().startsWith(`${host}/`)
    ? withoutScheme.slice(host.length + 1)
    : withoutScheme;
  const code = withoutHost.replace(/^\/+/, '').replace(/[?#].*$/, '');
  return code === '' ? null : code;
}

export function isLinkBlockReason(value: string | undefined): value is LinkBlockReason {
  return linkBlockReasons.some((reason) => reason === value);
}

/** The conflict reason of a refused block or unblock, if that is what it was. */
export function moderationConflictOf(error: unknown): string | undefined {
  return isDomainError(error) ? toPublicError(error).conflictReason : undefined;
}
