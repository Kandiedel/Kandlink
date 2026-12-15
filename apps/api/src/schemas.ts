import { deviceTypes, statisticsRanges } from '@kandlink/core';
import { z } from 'zod';

import { problemCodes } from './problem.ts';

import type { LinkState } from '@kandlink/core';

/**
 * The JSON the API answers with, as schemas: the OpenAPI document is generated from them,
 * the resource functions are typed by them and the tests check real answers against them.
 * Objects stay open in the document, so a field added later breaks no client.
 */

/** An ISO 8601 instant in UTC, e.g. `2027-01-31T23:00:00.000Z`. */
const instant = z.iso.datetime();
const count = z.int().min(0);

export const linkSchema = z.object({
  id: z.uuid().describe('Stable ID of the link.'),
  code: z.string().describe('The part of the short link after the slash.'),
  shortUrl: z.url().describe('The complete short link.'),
  targetUrl: z.url().describe('Where the short link leads.'),
  title: z.string().nullable().describe('Your own name for the link, `null` for none.'),
  status: z
    .enum(['active', 'disabled'])
    .describe('Set by you: a disabled link leads nowhere until it is active again.'),
  state: z
    .enum(['active', 'disabled', 'expired', 'blocked'] satisfies LinkState[])
    .describe(
      'What the short link does now: `expired` once `expiresAt` has passed, `blocked` when we blocked it, or the domain it points to, for breaking the rules. A blocked link can only be deleted.',
    ),
  expiresAt: instant.nullable().describe('When the link stops working, `null` for never.'),
  createdAt: instant,
  updatedAt: instant,
});

export const listedLinkSchema = linkSchema.extend({
  clicks: count.describe('All clicks of the link so far.'),
});

export const linkListSchema = z.object({
  data: z.array(listedLinkSchema),
  total: count.describe('Links that match, on all pages together.'),
  limit: count,
  offset: count,
});

const breakdownSchema = z.object({
  top: z
    .array(
      z.object({
        value: z.string().nullable().describe('`null` stands for "unknown".'),
        clicks: count,
      }),
    )
    .describe('The values with the most clicks, most first.'),
  otherClicks: count.describe('Clicks of all other values together.'),
});

export const statisticsSchema = z.object({
  range: z.enum(statisticsRanges),
  unit: z.enum(['hour', 'day', 'week']).describe('The length of each bucket.'),
  clicks: count,
  uniqueVisitors: count.describe(
    'Unique visitors of each UTC day, added up: a visitor on two days counts twice.',
  ),
  buckets: z
    .array(z.object({ start: instant, clicks: count }))
    .describe('Every period of the range in order, empty ones included.'),
  breakdowns: z.object({
    referrer: breakdownSchema.describe('Host names of the pages the clicks came from.'),
    country: breakdownSchema.describe('ISO 3166-1 alpha-2 country codes.'),
    deviceType: breakdownSchema.describe(`One of ${deviceTypes.join(', ')}.`),
    browser: breakdownSchema,
    os: breakdownSchema,
  }),
});

/** Problem Details (RFC 9457) with a stable `code`. */
export const problemSchema = z.object({
  type: z.string().describe('`about:blank` for now.'),
  title: z.string().describe('The HTTP status phrase.'),
  status: z.int().min(400).max(599),
  detail: z.string().describe('What went wrong, for people.'),
  code: z.enum(problemCodes).describe('What went wrong, for programs.'),
  invalidParams: z
    .array(
      z.object({
        name: z.string().describe('The parameter or field, `(body)` for the body as a whole.'),
        code: z.string().optional().describe('The broken rule, for `validation_failed`.'),
        reason: z.string(),
      }),
    )
    .optional()
    .describe('With `invalid_query`, `invalid_body` and `validation_failed`.'),
});

export type LinkJson = z.output<typeof linkSchema>;
export type ListedLinkJson = z.output<typeof listedLinkSchema>;
export type StatisticsJson = z.output<typeof statisticsSchema>;
