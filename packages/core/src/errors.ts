/**
 * Typed domain errors. Business logic throws these; the HTTP layers of the web app, API and
 * redirect service translate them with `toPublicError`. Anything else is treated as an
 * internal error whose details never reach the client.
 */

export const errorCodes = [
  'validation_failed',
  'unauthenticated',
  'forbidden',
  'not_found',
  'conflict',
  'rate_limited',
  'internal',
] as const;

export type ErrorCode = (typeof errorCodes)[number];

/** Field name → message keys. Keys are translated by the UI layer, never shown raw. */
export type FieldErrors = Readonly<Record<string, readonly string[]>>;

export abstract class DomainError extends Error {
  abstract readonly code: Exclude<ErrorCode, 'internal'>;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** Input was syntactically valid but violates a rule. */
export class ValidationError extends DomainError {
  readonly code = 'validation_failed';

  readonly fieldErrors: FieldErrors;

  constructor(fieldErrors: FieldErrors, options?: ErrorOptions) {
    super('Validation failed', options);
    this.fieldErrors = fieldErrors;
  }
}

/** No valid session or API key. */
export class UnauthenticatedError extends DomainError {
  readonly code = 'unauthenticated';

  constructor(options?: ErrorOptions) {
    super('Authentication required', options);
  }
}

/** Authenticated, but not allowed to perform this action. */
export class ForbiddenError extends DomainError {
  readonly code = 'forbidden';

  constructor(options?: ErrorOptions) {
    super('Forbidden', options);
  }
}

/**
 * The resource does not exist. Also used when it exists but belongs to someone else, so
 * that IDs of foreign resources cannot be probed.
 */
export class NotFoundError extends DomainError {
  readonly code = 'not_found';

  readonly resource: string;

  constructor(resource: string, options?: ErrorOptions) {
    super(`${resource} not found`, options);
    this.resource = resource;
  }
}

/** The action conflicts with the current state, e.g. an alias that is already taken. */
export class ConflictError extends DomainError {
  readonly code = 'conflict';

  readonly reason: string;

  constructor(reason: string, options?: ErrorOptions) {
    super(`Conflict: ${reason}`, options);
    this.reason = reason;
  }
}

export class RateLimitedError extends DomainError {
  readonly code = 'rate_limited';

  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, options?: ErrorOptions) {
    super('Too many requests', options);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const httpStatusByCode = {
  validation_failed: 422,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  internal: 500,
} as const satisfies Record<ErrorCode, number>;

/** What may be sent to a client. Contains no messages, stacks or causes. */
export interface PublicError {
  readonly code: ErrorCode;
  readonly status: (typeof httpStatusByCode)[ErrorCode];
  readonly fieldErrors?: FieldErrors;
  readonly conflictReason?: string;
  readonly retryAfterSeconds?: number;
}

export function toPublicError(error: unknown): PublicError {
  if (!(error instanceof DomainError)) {
    return { code: 'internal', status: httpStatusByCode.internal };
  }
  const base = { code: error.code, status: httpStatusByCode[error.code] };
  if (error instanceof ValidationError) {
    return { ...base, fieldErrors: error.fieldErrors };
  }
  if (error instanceof ConflictError) {
    return { ...base, conflictReason: error.reason };
  }
  if (error instanceof RateLimitedError) {
    return { ...base, retryAfterSeconds: error.retryAfterSeconds };
  }
  return base;
}
