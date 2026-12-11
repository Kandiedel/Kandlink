/**
 * Detects configured domains that are hard-coded outside the places allowed to hold them.
 * Used by `scripts/check-hardcoded-domains.ts`; kept pure so that it can be unit-tested.
 */

/** Repository paths (POSIX, relative to the root) that may contain real domains. */
const ALLOWED_PATH_PATTERNS: readonly RegExp[] = [
  /^\.env\.example$/,
  /^packages\/site-config\//,
  /^docs\//,
];

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface DomainFinding {
  readonly path: string;
  readonly line: number;
  readonly domain: string;
}

export function isAllowedPath(path: string): boolean {
  return ALLOWED_PATH_PATTERNS.some((pattern) => pattern.test(path));
}

/**
 * Collects the host names of all URL values and the domains of all email values in an
 * env file. Local development hosts are ignored because they are not brand domains.
 */
export function extractDomains(envFile: string): string[] {
  const domains = new Set<string>();
  for (const rawLine of envFile.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const value = line.slice(line.indexOf('=') + 1).trim();
    const domain = domainOf(value);
    if (domain !== undefined && !LOCAL_HOSTNAMES.has(domain)) {
      domains.add(domain);
    }
  }
  return [...domains].sort();
}

function domainOf(value: string): string | undefined {
  const email = /^[^\s@:/]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/i.exec(value);
  if (email?.[1] !== undefined) {
    return email[1].toLowerCase();
  }
  if (!URL.canParse(value)) {
    return undefined;
  }
  const url = new URL(value);
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.hostname : undefined;
}

/**
 * Finds each domain in `content`, including as part of a subdomain (`app.example.com`
 * contains `example.com`), but not as part of a longer label (`notexample.com`).
 */
export function findDomains(
  domains: readonly string[],
  path: string,
  content: string,
): DomainFinding[] {
  const findings: DomainFinding[] = [];
  const patterns = domains.map((domain) => ({
    domain,
    pattern: new RegExp(`(?<![a-z0-9-])${escapeRegExp(domain)}(?![a-z0-9-])`, 'i'),
  }));
  content.split(/\r?\n/).forEach((text, index) => {
    for (const { domain, pattern } of patterns) {
      if (pattern.test(text)) {
        findings.push({ path, line: index + 1, domain });
      }
    }
  });
  return findings;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
