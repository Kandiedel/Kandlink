import {
  linkSearchMaxLength,
  linkSliceMaxLimit,
  linkSorts,
  linkStateFilters,
  statisticsRanges,
} from '@kandlink/core';
import { linkCreationRule } from '@kandlink/server';
import { z } from 'zod';

import { createLinkSchema, maxBodyBytes, updateLinkSchema } from './body.ts';
import { defaultLinkLimit, maxLinkOffset } from './query.ts';
import { apiRateLimitRules } from './rate-limits.ts';
import { linkListSchema, linkSchema, problemSchema, statisticsSchema } from './schemas.ts';

import type { ApiKeyScope } from '@kandlink/core';

/**
 * The OpenAPI 3.1 document of the API, served at `/v1/openapi.json`. Every route of the app
 * is listed in `apiOperations` (a test holds both together); the JSON schemas come from the
 * same zod schemas that check requests and type the answers.
 */

type JsonObject = Record<string, unknown>;

/** The error answers in `components.responses`, by HTTP status. */
const errorResponses = {
  400: 'BadRequest',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'NotFound',
  409: 'Conflict',
  413: 'ContentTooLarge',
  415: 'UnsupportedMediaType',
  422: 'UnprocessableContent',
  429: 'TooManyRequests',
  503: 'ServiceUnavailable',
} as const;

type ErrorStatus = keyof typeof errorResponses;

export interface ApiOperation {
  readonly method: 'get' | 'post' | 'patch' | 'delete';
  /** In OpenAPI form: `/v1/links/{id}`. */
  readonly path: string;
  readonly operationId: string;
  readonly summary: string;
  readonly description?: string;
  /**
   * The scope the key needs; `null` for the one endpoint without a key. Every key may read,
   * so only `write` endpoints answer 403 `insufficient_scope`.
   */
  readonly scope: ApiKeyScope | null;
  readonly parameters?: readonly JsonObject[];
  /** A schema in `components.schemas`. */
  readonly requestBody?: string;
  readonly success: {
    readonly status: number;
    readonly description: string;
    /** The JSON schema of the body; none for 204. */
    readonly schema?: JsonObject;
    readonly headers?: JsonObject;
  };
  /** Beyond those of every endpoint with a key: 401, 429 and 503. */
  readonly errors?: readonly ErrorStatus[];
}

const ref = (kind: 'schemas' | 'responses' | 'parameters', name: string) => ({
  $ref: `#/components/${kind}/${name}`,
});

const query = (name: string, description: string, schema: JsonObject): JsonObject => ({
  name,
  in: 'query',
  required: false,
  description,
  schema,
});

export const apiOperations: readonly ApiOperation[] = [
  {
    method: 'get',
    path: '/v1/openapi.json',
    operationId: 'getOpenApiDocument',
    summary: 'This document',
    description: 'The only endpoint that needs no key.',
    scope: null,
    success: { status: 200, description: 'The OpenAPI document.', schema: { type: 'object' } },
  },
  {
    method: 'get',
    path: '/v1/links',
    operationId: 'listLinks',
    summary: 'List links',
    description: 'Your links with their clicks, one page at a time.',
    scope: 'read',
    parameters: [
      query('limit', 'Links per page.', {
        type: 'integer',
        minimum: 1,
        maximum: linkSliceMaxLimit,
        default: defaultLinkLimit,
      }),
      query('offset', 'Links to skip.', {
        type: 'integer',
        minimum: 0,
        maximum: maxLinkOffset,
        default: 0,
      }),
      query('q', 'Finds links whose code, target or title contains the text.', {
        type: 'string',
        maxLength: linkSearchMaxLength,
      }),
      query('status', 'Only links in this state.', {
        type: 'string',
        enum: linkStateFilters,
        default: 'all',
      }),
      query('sort', 'The order of the links.', {
        type: 'string',
        enum: linkSorts,
        default: 'newest',
      }),
    ],
    success: { status: 200, description: 'A page of links.', schema: ref('schemas', 'LinkList') },
    errors: [400],
  },
  {
    method: 'post',
    path: '/v1/links',
    operationId: 'createLink',
    summary: 'Create a link',
    description:
      `Needs a confirmed email address. Counts into the same budget as the dashboard: ` +
      `${String(linkCreationRule.limit)} new links per hour and account, counted before ` +
      `the body is checked.`,
    scope: 'write',
    requestBody: 'CreateLink',
    success: {
      status: 201,
      description: 'The new link.',
      schema: ref('schemas', 'Link'),
      headers: {
        Location: {
          description: 'The path of the new link.',
          schema: { type: 'string' },
        },
      },
    },
    errors: [400, 403, 413, 415, 422],
  },
  {
    method: 'get',
    path: '/v1/links/{id}',
    operationId: 'getLink',
    summary: 'Get a link',
    scope: 'read',
    parameters: [ref('parameters', 'LinkId')],
    success: { status: 200, description: 'The link.', schema: ref('schemas', 'Link') },
    errors: [404],
  },
  {
    method: 'patch',
    path: '/v1/links/{id}',
    operationId: 'updateLink',
    summary: 'Change a link',
    description:
      'Changes only the fields in the body. The code of a link never changes, and a blocked link (or one to a blocked domain) cannot be changed.',
    scope: 'write',
    parameters: [ref('parameters', 'LinkId')],
    requestBody: 'UpdateLink',
    success: { status: 200, description: 'The changed link.', schema: ref('schemas', 'Link') },
    errors: [400, 403, 404, 409, 413, 415, 422],
  },
  {
    method: 'delete',
    path: '/v1/links/{id}',
    operationId: 'deleteLink',
    summary: 'Delete a link',
    description: 'Deletes the link with its statistics. Its code is never given out again.',
    scope: 'write',
    parameters: [ref('parameters', 'LinkId')],
    success: { status: 204, description: 'The link is deleted.' },
    errors: [403, 404],
  },
  {
    method: 'get',
    path: '/v1/links/{id}/stats',
    operationId: 'getLinkStatistics',
    summary: 'Get the statistics of a link',
    scope: 'read',
    parameters: [
      ref('parameters', 'LinkId'),
      query('range', 'The time range, ending now.', {
        type: 'string',
        enum: statisticsRanges,
        default: '30d',
      }),
    ],
    success: {
      status: 200,
      description: 'The statistics.',
      schema: ref('schemas', 'LinkStatistics'),
    },
    errors: [400, 404],
  },
];

/** JSON schemas of a zod registry, as `components.schemas` entries. */
function jsonSchemas(entries: Readonly<Record<string, z.ZodType>>, io: 'input' | 'output') {
  const registry = z.registry<{ id: string }>();
  for (const [id, schema] of Object.entries(entries)) {
    registry.add(schema, { id });
  }
  const { schemas } = z.toJSONSchema(registry, {
    io,
    uri: (id) => `#/components/schemas/${id}`,
    override: ({ jsonSchema }) => {
      // `format` says it (`date-time`, `uuid`); zod's long pattern adds nothing for a reader.
      if (jsonSchema.format !== undefined) {
        delete jsonSchema.pattern;
      }
      // Answers may gain fields later without breaking clients; bodies stay strict.
      if (io === 'output' && jsonSchema.additionalProperties === false) {
        delete jsonSchema.additionalProperties;
      }
    },
  });
  return Object.fromEntries(
    Object.entries(schemas).map(([id, { $schema: _dialect, $id: _id, ...schema }]) => [id, schema]),
  );
}

const problemContent = { 'application/problem+json': { schema: ref('schemas', 'Problem') } };

const retryAfter = {
  'Retry-After': { description: 'Seconds to wait.', schema: { type: 'integer' } },
};

const wwwAuthenticate = {
  'WWW-Authenticate': { description: 'The Bearer challenge.', schema: { type: 'string' } },
};

const problem = (description: string, headers?: JsonObject) => ({
  description,
  ...(headers === undefined ? {} : { headers }),
  content: problemContent,
});

function operationObject(operation: ApiOperation): JsonObject {
  const { success } = operation;
  const errors: ErrorStatus[] =
    operation.scope === null ? [] : [401, ...(operation.errors ?? []), 429, 503];
  return {
    operationId: operation.operationId,
    summary: operation.summary,
    ...(operation.description === undefined ? {} : { description: operation.description }),
    tags: [operation.scope === null ? 'API' : 'Links'],
    security: operation.scope === null ? [] : [{ apiKey: [] }],
    ...(operation.scope === null ? {} : { 'x-scope': operation.scope }),
    ...(operation.parameters === undefined ? {} : { parameters: operation.parameters }),
    ...(operation.requestBody === undefined
      ? {}
      : {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: ref('schemas', operation.requestBody) } },
          },
        }),
    responses: {
      [String(success.status)]: {
        description: success.description,
        ...(success.headers === undefined ? {} : { headers: success.headers }),
        ...(success.schema === undefined
          ? {}
          : { content: { 'application/json': { schema: success.schema } } }),
      },
      ...Object.fromEntries(
        errors.map((status) => [String(status), ref('responses', errorResponses[status])]),
      ),
    },
  };
}

export interface OpenApiDocumentOptions {
  /** E.g. `Kandlink API`; comes from the site config. */
  readonly title: string;
  /** The API origin, e.g. `https://api.example.com`. */
  readonly serverUrl: string;
}

export function createOpenApiDocument({ title, serverUrl }: OpenApiDocumentOptions) {
  const paths: Record<string, Record<string, JsonObject>> = {};
  for (const operation of apiOperations) {
    paths[operation.path] = {
      ...paths[operation.path],
      [operation.method]: operationObject(operation),
    };
  }
  const { keyRequests } = apiRateLimitRules;
  return {
    openapi: '3.1.1',
    info: {
      title,
      version: '1',
      description:
        `Your links and their statistics. Every request but the one for this document needs ` +
        `an API key from your account: \`Authorization: Bearer <key>\`. A key can read, or ` +
        `read and write. Each key may make ${String(keyRequests.limit)} requests per ` +
        `minute. Errors are Problem Details (RFC 9457) with a stable \`code\`.`,
    },
    servers: [{ url: serverUrl }],
    tags: [
      { name: 'Links', description: 'Your links and their statistics.' },
      { name: 'API', description: 'About the API itself.' },
    ],
    paths,
    components: {
      securitySchemes: {
        apiKey: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'API key',
          description: 'A personal API key, created in your account.',
        },
      },
      parameters: {
        LinkId: {
          name: 'id',
          in: 'path',
          required: true,
          description: 'The `id` of a link.',
          schema: { type: 'string', format: 'uuid' },
        },
      },
      schemas: {
        ...jsonSchemas(
          {
            Link: linkSchema,
            LinkList: linkListSchema,
            LinkStatistics: statisticsSchema,
            Problem: problemSchema,
          },
          'output',
        ),
        ...jsonSchemas({ CreateLink: createLinkSchema, UpdateLink: updateLinkSchema }, 'input'),
      },
      responses: {
        BadRequest: problem(
          '`invalid_query`: a query parameter is invalid. `invalid_body`: the body is not ' +
            'JSON or a field has the wrong form; unknown fields are refused.',
        ),
        Unauthorized: problem('`unauthorized`: the key is missing or not valid.', wwwAuthenticate),
        Forbidden: problem(
          '`insufficient_scope`: the key may only read. `email_unverified`: the account ' +
            'has no confirmed email address yet (creating links only).',
          wwwAuthenticate,
        ),
        NotFound: problem('`not_found`: there is no such link in your account.'),
        Conflict: problem(
          '`link_blocked`: the link, or the domain it points to, is blocked; it can only be deleted.',
        ),
        ContentTooLarge: problem(
          `\`body_too_large\`: the body has more than ${String(maxBodyBytes)} bytes.`,
        ),
        UnsupportedMediaType: problem(
          '`unsupported_media_type`: the body is not sent as `application/json`.',
        ),
        UnprocessableContent: problem(
          '`validation_failed`: the link breaks a rule; `invalidParams` names the field ' +
            'and the rule, e.g. `alias.taken`.',
        ),
        TooManyRequests: problem('`rate_limited`: too many requests.', retryAfter),
        ServiceUnavailable: problem(
          '`unavailable`: a limit cannot be checked right now.',
          retryAfter,
        ),
      },
    },
  };
}
