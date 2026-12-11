import { describe, expect, it } from 'vitest';

import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  toPublicError,
  UnauthenticatedError,
  ValidationError,
} from '../src/index.ts';

describe('domain errors', () => {
  it('carry their class name and code', () => {
    const error = new NotFoundError('link');

    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('NotFoundError');
    expect(error.code).toBe('not_found');
    expect(error.message).toBe('link not found');
  });

  it('keep the cause for logging', () => {
    const cause = new Error('unique violation');

    expect(new ConflictError('alias_taken', { cause }).cause).toBe(cause);
  });
});

describe('toPublicError', () => {
  it.each([
    [new UnauthenticatedError(), { code: 'unauthenticated', status: 401 }],
    [new ForbiddenError(), { code: 'forbidden', status: 403 }],
    [new NotFoundError('link'), { code: 'not_found', status: 404 }],
  ])('maps %s', (error, expected) => {
    expect(toPublicError(error)).toEqual(expected);
  });

  it('includes field errors for validation failures', () => {
    const error = new ValidationError({ url: ['errors.url.invalid'] });

    expect(toPublicError(error)).toEqual({
      code: 'validation_failed',
      status: 422,
      fieldErrors: { url: ['errors.url.invalid'] },
    });
  });

  it('includes the reason for conflicts and the delay for rate limits', () => {
    expect(toPublicError(new ConflictError('alias_taken'))).toEqual({
      code: 'conflict',
      status: 409,
      conflictReason: 'alias_taken',
    });
    expect(toPublicError(new RateLimitedError(30))).toEqual({
      code: 'rate_limited',
      status: 429,
      retryAfterSeconds: 30,
    });
  });

  it('hides everything about unexpected errors', () => {
    const leaky = new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2');

    expect(toPublicError(leaky)).toEqual({ code: 'internal', status: 500 });
    expect(toPublicError('thrown string')).toEqual({ code: 'internal', status: 500 });
    expect(toPublicError(undefined)).toEqual({ code: 'internal', status: 500 });
  });
});
