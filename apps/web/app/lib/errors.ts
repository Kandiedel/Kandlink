import { isRouteErrorResponse } from 'react-router';

export type ErrorKind = 'notFound' | 'tooManyRequests' | 'request' | 'unavailable' | 'server';

export interface ErrorView {
  readonly status: number;
  readonly kind: ErrorKind;
}

/**
 * The brand name a `requestError` response carries for the page header, because the root
 * loader did not run for refused requests.
 */
export function errorBrandName(error: unknown): string | undefined {
  if (!isRouteErrorResponse(error)) {
    return undefined;
  }
  const value: unknown = error.data;
  const brandName: unknown =
    typeof value === 'object' && value !== null ? Reflect.get(value, 'brandName') : undefined;
  return typeof brandName === 'string' ? brandName : undefined;
}

/**
 * Maps whatever reached an error boundary to the page to show. Only the status code is
 * used: messages, stacks and data of errors never reach the page (only the
 * preferences and brand name of `requestError` responses are read, by their own helpers).
 */
export function errorView(error: unknown): ErrorView {
  if (!isRouteErrorResponse(error)) {
    return { status: 500, kind: 'server' };
  }
  const { status } = error;
  if (status === 404) {
    return { status, kind: 'notFound' };
  }
  if (status === 429) {
    return { status, kind: 'tooManyRequests' };
  }
  if (status === 503) {
    return { status, kind: 'unavailable' };
  }
  return { status, kind: status >= 400 && status < 500 ? 'request' : 'server' };
}
