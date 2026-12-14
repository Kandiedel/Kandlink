import type { AppMessageKey } from '@kandlink/i18n';

/**
 * Translation keys for the error codes of the link rules (`@kandlink/core`) and of the link
 * forms. The codes travel from the action to the page; only this map turns them into text.
 */
export const linkErrorMessages = {
  'targetUrl.required': 'links.errors.targetUrl.required',
  'targetUrl.invalid': 'links.errors.targetUrl.invalid',
  'targetUrl.scheme': 'links.errors.targetUrl.scheme',
  'targetUrl.credentials': 'links.errors.targetUrl.credentials',
  'targetUrl.tooLong': 'links.errors.targetUrl.tooLong',
  'targetUrl.ownDomain': 'links.errors.targetUrl.ownDomain',
  'targetUrl.blocked': 'links.errors.targetUrl.blocked',
  'alias.invalid': 'links.errors.alias.invalid',
  'alias.reserved': 'links.errors.alias.reserved',
  'alias.taken': 'links.errors.alias.taken',
  'title.tooLong': 'links.errors.title.tooLong',
  'expiresAt.invalid': 'links.errors.expiresAt.invalid',
  'expiresAt.past': 'links.errors.expiresAt.past',
  'status.invalid': 'links.errors.status.invalid',
  'confirm.mismatch': 'links.errors.confirm.mismatch',
} as const satisfies Record<string, AppMessageKey>;

export type LinkErrorCode = keyof typeof linkErrorMessages;

export function isLinkErrorCode(value: unknown): value is LinkErrorCode {
  return typeof value === 'string' && Object.hasOwn(linkErrorMessages, value);
}

/** One error code per field, as the link forms show them. */
export type LinkFormErrors = Partial<Record<string, LinkErrorCode>>;
