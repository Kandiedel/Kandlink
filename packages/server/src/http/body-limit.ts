/** Answers a request that must not reach the app, or `undefined` to let it through. */
export type BodyLimit = (request: Request) => Response | undefined;

/**
 * Checks the declared body size of a request before the app reads it. A declared
 * `Content-Length` bounds the body (Node's HTTP parser never reads past it), so requests
 * that stream a body of unknown length are refused instead of being read until a limit.
 * `maxBytes` is the largest body the app accepts: enough for its own forms, and no more.
 */
export function createBodyLimit(maxBytes: number): BodyLimit {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError('maxBytes must be a non-negative integer');
  }
  return (request) => {
    if (request.method === 'GET' || request.method === 'HEAD') {
      return undefined;
    }
    const declaredLength = request.headers.get('content-length');
    if (declaredLength === null) {
      return request.headers.has('transfer-encoding')
        ? plainResponse(411, 'Length Required')
        : undefined;
    }
    if (!/^\d{1,15}$/.test(declaredLength)) {
      return plainResponse(400, 'Bad Request');
    }
    return Number(declaredLength) > maxBytes ? plainResponse(413, 'Content Too Large') : undefined;
  };
}

export function plainResponse(status: number, text: string): Response {
  return new Response(text, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
