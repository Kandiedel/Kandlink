import { z } from 'zod';

import type { InvalidParam } from './query.ts';
import type {
  AliasError,
  CreateLinkInput,
  ExpiresAtError,
  TargetUrlError,
  TitleError,
  UpdateLinkInput,
} from '@kandlink/core';

/** Largest accepted request body: a link with the longest URL and title fits many times. */
export const maxBodyBytes = 16 * 1024;

/** Far above what the link rules accept; longer values never reach them. */
const maxStringLength = 4096;

const text = z.string().max(maxStringLength);
/** ISO 8601 with a time zone offset or `Z`, e.g. `2027-01-31T23:00:00Z`. */
const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

/**
 * Bodies are checked strictly: an unknown field (a typo like `target_url`) is refused
 * instead of being ignored, so a request never quietly does less than it says.
 */
export const createLinkSchema = z.strictObject({
  targetUrl: text.describe('Where the short link leads: an https:// or http:// address.'),
  alias: text
    .optional()
    .describe(
      'Your own code instead of a random one: 3 to 50 lower-case letters, digits or hyphens.',
    ),
  title: text.optional().describe('Your own name for the link, up to 200 characters.'),
  expiresAt: instant
    .nullable()
    .optional()
    .describe('When the link stops working, in the future; `null` or missing for never.'),
});

export const updateLinkSchema = z
  .strictObject({
    targetUrl: text.optional().describe('A new target: an https:// or http:// address.'),
    title: text.nullable().optional().describe('A new name; `null` or `""` removes it.'),
    status: z
      .enum(['active', 'disabled'])
      .optional()
      .describe('`disabled` stops the short link until it is `active` again.'),
    expiresAt: instant
      .nullable()
      .optional()
      .describe('A new expiry in the future; `null` lets the link work forever.'),
  })
  .refine((body) => Object.keys(body).length > 0, { error: 'must change at least one field' })
  // The check above, for the OpenAPI document.
  .meta({ minProperties: 1 });

export type BodyResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly invalid: readonly InvalidParam[] };

function parse<T>(schema: z.ZodType<T>, body: unknown): BodyResult<T> {
  const result = schema.safeParse(body);
  if (result.success) {
    return { ok: true, value: result.data };
  }
  return {
    ok: false,
    invalid: result.error.issues.map((issue) => ({
      name: issue.path.length === 0 ? '(body)' : issue.path.join('.'),
      reason:
        issue.code === 'unrecognized_keys'
          ? `unknown field${issue.keys.length === 1 ? '' : 's'} ${issue.keys.join(', ')}`
          : issue.message,
    })),
  };
}

export function parseCreateLinkBody(body: unknown): BodyResult<CreateLinkInput> {
  return parse(createLinkSchema, body);
}

export function parseUpdateLinkBody(body: unknown): BodyResult<UpdateLinkInput> {
  const parsed = parse(updateLinkSchema, body);
  if (!parsed.ok) {
    return parsed;
  }
  const { title, ...rest } = parsed.value;
  // The link rules read an empty title as "no title".
  return { ok: true, value: title === undefined ? rest : { ...rest, title: title ?? '' } };
}

/** What a field error of the link rules means, for programs and the people who write them. */
const linkErrorReasons: Record<TargetUrlError | AliasError | TitleError | ExpiresAtError, string> =
  {
    'targetUrl.required': 'is required',
    'targetUrl.invalid': 'must be a complete web address, e.g. https://example.com/page',
    'targetUrl.scheme': 'must start with https:// or http://',
    'targetUrl.credentials': 'must not contain a user name or password',
    'targetUrl.tooLong': 'must be at most 2048 characters',
    'targetUrl.ownDomain': 'must not point to this service itself',
    'targetUrl.blocked': 'points to a domain that cannot be shortened',
    'alias.invalid': 'must be 3 to 50 lower-case letters, digits or single hyphens inside',
    'alias.reserved': 'is reserved',
    'alias.taken': 'is already taken',
    'title.tooLong': 'must be at most 200 characters',
    'expiresAt.past': 'must be in the future',
  };

export function linkErrorReason(code: string): string {
  return Object.entries(linkErrorReasons).find(([known]) => known === code)?.[1] ?? 'is invalid';
}
