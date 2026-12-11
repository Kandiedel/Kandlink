/**
 * Fails when a domain from `.env.example` appears anywhere outside the central
 * configuration. Run from the repository root: `pnpm check:domains`.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stderr, stdout } from 'node:process';

import { extractDomains, findDomains, isAllowedPath } from '../src/domain-guard.ts';

const BINARY_EXTENSIONS = /\.(?:png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mmdb|pdf|zip|gz)$/i;

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const domains = extractDomains(readFileSync(join(root, '.env.example'), 'utf8'));

if (domains.length === 0) {
  stderr.write('check:domains: no domains found in .env.example, refusing to pass.\n');
  process.exit(1);
}

// Tracked files plus new, not yet ignored files, so that a check before committing works.
const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  { cwd: root, encoding: 'utf8' },
)
  .split('\0')
  .filter((path) => path !== '' && !isAllowedPath(path) && !BINARY_EXTENSIONS.test(path));

const findings = files.flatMap((path) => {
  const content = readIfPresent(join(root, path));
  return content === undefined ? [] : findDomains(domains, path, content);
});

if (findings.length > 0) {
  stderr.write('Hard-coded domains found. Read them from @kandlink/site-config instead:\n');
  for (const finding of findings) {
    stderr.write(`  ${finding.path}:${String(finding.line)}  ${finding.domain}\n`);
  }
  process.exit(1);
}

stdout.write(`check:domains: ${String(files.length)} files clean (${domains.join(', ')}).\n`);

/** Files deleted in the working tree are still listed by `git ls-files --cached`. */
function readIfPresent(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}
