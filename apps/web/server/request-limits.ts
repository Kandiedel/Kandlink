/**
 * Largest request body the app accepts. Its forms send a few hundred bytes; long target
 * URLs stay far below this. Larger bodies are refused before any of them is read.
 */
export const maxRequestBodyBytes = 64 * 1024;

/**
 * Checks the declared body size of a request before the app reads it. A declared
 * `Content-Length` bounds the body (Node's HTTP parser never reads past it), so requests
 * that stream a body of unknown length are refused instead of being read until a limit.
 */
export function rejectOversizedBody(request: Request): Response | undefined {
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
  return Number(declaredLength) > maxRequestBodyBytes
    ? plainResponse(413, 'Content Too Large')
    : undefined;
}

export function plainResponse(status: number, text: string): Response {
  return new Response(text, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
