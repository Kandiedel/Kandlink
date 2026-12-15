// The link rules of @kandlink/core use node:crypto and must never reach the browser (see
// accounts.server.ts). Route modules import them, and the link view, only from here.
import {
  isDomainError,
  isValidationError,
  linkBlockedConflict,
  linkState,
  toPublicError,
} from '@kandlink/core';

import { siteConfig } from './config.server.ts';
import { formValue } from './forms.server.ts';
import { isLinkErrorCode } from './link-messages.ts';
import { fallbackTimeZone, isTimeZone, parseLocalDateTime } from './local-time.ts';
import { requestError } from './request-error.server.ts';

import type { LinkErrorCode, LinkFormErrors } from './link-messages.ts';
import type { LinkView } from './link-view.ts';
import type { FieldErrors, Link } from '@kandlink/core';

export {
  aliasMaxLength,
  isShortCode,
  isValidationError,
  linkSorts,
  linkStateFilters,
  linkTitleMaxLength,
  parseLinkListQuery,
  targetUrlMaxLength,
} from '@kandlink/core';
export type { LinkView } from './link-view.ts';

export function toLinkView(link: Link, now = new Date()): LinkView {
  return {
    id: link.id,
    code: link.code,
    isAlias: link.isAlias,
    targetUrl: link.targetUrl,
    title: link.title,
    state: linkState(link, now),
    blockReason: link.blockReason,
    targetBlocked: link.targetBlocked,
    expiresAt: link.expiresAt?.toISOString() ?? null,
    createdAt: link.createdAt.toISOString(),
    shortUrl: `${siteConfig.origins.shortLink}/${link.code}`,
    shortText: `${shortLinkPrefix()}${link.code}`,
  };
}

/** The fixed part in front of an alias: the short link host and a slash. */
export function shortLinkPrefix(): string {
  return `${siteConfig.hosts.shortLink}/`;
}

/**
 * The code in what someone typed: the code itself, or the short link with or without its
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

/**
 * Turns a refused link operation into the error page: an unconfirmed address (403) or a
 * link that does not exist or belongs to someone else (404, the same for both). Validation
 * errors are left to the caller, which shows them in the form; anything else is rethrown.
 */
export function linkErrorResponse(request: Request, error: unknown): unknown {
  if (isDomainError(error) && !isValidationError(error)) {
    return requestError(request, toPublicError(error).status);
  }
  return error;
}

/** Whether a change was refused because an admin blocked the link. */
export function isLinkBlockedError(error: unknown): boolean {
  return isDomainError(error) && toPublicError(error).conflictReason === linkBlockedConflict;
}

/** One known error code per field; unknown codes are dropped rather than shown raw. */
export function firstLinkErrors(fieldErrors: FieldErrors): LinkFormErrors {
  const errors: Record<string, LinkErrorCode> = {};
  for (const [field, codes] of Object.entries(fieldErrors)) {
    const code = codes.find(isLinkErrorCode);
    if (code !== undefined) {
      errors[field] = code;
    }
  }
  return errors;
}

/** The expiry fields of a link form as sent, to show them again after an error. */
export interface SubmittedExpiry {
  readonly value: string;
  readonly timeZone: string;
}

export type ExpiryInput =
  | { readonly ok: true; readonly expiresAt: Date | null; readonly submitted: SubmittedExpiry }
  | { readonly ok: false; readonly submitted: SubmittedExpiry };

/**
 * Reads `expiresAt` (a `datetime-local` value) in the zone of the hidden `timeZone` field.
 * Forms sent without JavaScript carry `UTC`, which the page states next to the field.
 */
export function readExpiry(form: FormData): ExpiryInput {
  const value = (formValue(form, 'expiresAt') ?? '').trim();
  const zone = formValue(form, 'timeZone') ?? '';
  const timeZone = isTimeZone(zone) ? zone : fallbackTimeZone;
  const submitted = { value, timeZone };
  const expiresAt = parseLocalDateTime(value, timeZone);
  return expiresAt === undefined ? { ok: false, submitted } : { ok: true, expiresAt, submitted };
}
