/**
 * Error answers as Problem Details (RFC 9457): `application/problem+json` with `type`,
 * `title`, `status` and `detail`, plus `code`, a stable machine-readable name of the error.
 * `type` stays `about:blank` until the documentation (step 19) gives every code a page;
 * the title is then the HTTP status phrase, as the RFC asks for.
 */

/** Every `code` an error answer can have. */
export const problemCodes = [
  'unauthorized',
  'insufficient_scope',
  'not_found',
  'method_not_allowed',
  'invalid_query',
  'invalid_body',
  'body_too_large',
  'unsupported_media_type',
  'validation_failed',
  'email_unverified',
  'link_blocked',
  'rate_limited',
  'unavailable',
  'internal_error',
] as const;

export type ProblemCode = (typeof problemCodes)[number];

const titles: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  409: 'Conflict',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

export interface Problem {
  readonly status: number;
  readonly code: ProblemCode;
  readonly detail: string;
  /** Further members, e.g. the invalid fields. */
  readonly extensions?: Readonly<Record<string, unknown>>;
  readonly headers?: Readonly<Record<string, string>>;
}

export function problemResponse({
  status,
  code,
  detail,
  extensions = {},
  headers = {},
}: Problem): Response {
  const body = {
    ...extensions,
    type: 'about:blank',
    title: titles[status] ?? 'Error',
    status,
    detail,
    code,
  };
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/problem+json' },
  });
}
