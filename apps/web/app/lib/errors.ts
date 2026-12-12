import { isRouteErrorResponse } from 'react-router';

export type ErrorKind = 'notFound' | 'request' | 'server';

export interface ErrorView {
  readonly status: number;
  readonly kind: ErrorKind;
}

/**
 * Maps whatever reached an error boundary to the page to show. Only the status code is
 * used: messages, stacks and data of errors never reach the page.
 */
export function errorView(error: unknown): ErrorView {
  if (!isRouteErrorResponse(error)) {
    return { status: 500, kind: 'server' };
  }
  const { status } = error;
  if (status === 404) {
    return { status, kind: 'notFound' };
  }
  return { status, kind: status >= 400 && status < 500 ? 'request' : 'server' };
}
