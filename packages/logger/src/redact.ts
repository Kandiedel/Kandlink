import { isIPv4, isIPv6 } from 'node:net';

export const REDACTED = '[REDACTED]';
export const EMAIL_PLACEHOLDER = '[email]';

/** Keys whose values are secrets. Matched after lower-casing and removing `-` and `_`. */
const SECRET_KEY =
  /password|passwd|secret|token|apikey|authorization|cookie|session|csrf|credential|privatekey/;
/** Keys whose values are IP addresses (or lists of them, e.g. `x-forwarded-for`). */
const IP_KEY = /^(ip|ipaddress|clientip|remoteaddress|remoteaddr|xforwardedfor|xrealip)$/;
// The top-level domain must contain letters, so `package@1.2.3` in stack traces stays intact.
const EMAIL_PATTERN = /[a-z0-9._%+-]+@(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9]/gi;

/** Deeper structures are cut off; log objects should be flat and small anyway. */
const MAX_DEPTH = 8;

export function scrubText(text: string): string {
  return text.replace(EMAIL_PATTERN, EMAIL_PLACEHOLDER);
}

/**
 * Truncates an IP address so that it no longer identifies a person: IPv4 keeps /24,
 * IPv6 keeps /48. Anything that is not an IP address is redacted completely.
 */
export function anonymizeIp(value: string): string {
  const ip = value.trim();
  if (isIPv4(ip)) {
    return ip.replace(/\.\d+$/, '.0');
  }
  if (isIPv6(ip)) {
    const groups = expandIpv6(ip);
    return groups === undefined ? REDACTED : `${groups.slice(0, 3).join(':')}::`;
  }
  return REDACTED;
}

function expandIpv6(ip: string): string[] | undefined {
  if (ip.includes('.')) {
    // IPv4-mapped or -embedded addresses: redact instead of risking a partial leak.
    return undefined;
  }
  const [head = '', tail = ''] = ip.split('::');
  const headGroups = head === '' ? [] : head.split(':');
  const tailGroups = tail === '' ? [] : tail.split(':');
  const missing = 8 - headGroups.length - tailGroups.length;
  return [...headGroups, ...Array.from({ length: missing }, () => '0'), ...tailGroups];
}

/**
 * Returns a copy of `value` that is safe to log: secrets are replaced, IP addresses are
 * truncated and email addresses are removed from all strings. Errors become plain objects.
 */
export function redact(value: unknown): unknown {
  return redactValue(value, 0, new WeakSet());
}

function redactValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') {
    return scrubText(value);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return '[Truncated]';
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item: unknown) => redactValue(item, depth + 1, seen));
  }
  if (value instanceof Error) {
    return redactValue(serializeError(value), depth, seen);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }

  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    result[key] = redactEntry(key, entry, depth, seen);
  }
  return result;
}

function redactEntry(key: string, value: unknown, depth: number, seen: WeakSet<object>): unknown {
  const normalizedKey = key.toLowerCase().replace(/[-_]/g, '');
  if (SECRET_KEY.test(normalizedKey)) {
    return value === undefined || value === null ? value : REDACTED;
  }
  if (IP_KEY.test(normalizedKey) && typeof value === 'string') {
    return value.split(',').map(anonymizeIp).join(', ');
  }
  if (normalizedKey.includes('email') && typeof value === 'string') {
    return EMAIL_PLACEHOLDER;
  }
  return redactValue(value, depth + 1, seen);
}

function serializeError(error: Error): Record<string, unknown> {
  const serialized: Record<string, unknown> = {
    type: error.name,
    message: error.message,
    stack: error.stack,
  };
  if ('code' in error) {
    serialized['code'] = error.code;
  }
  if (error.cause !== undefined) {
    serialized['cause'] = error.cause;
  }
  return serialized;
}
