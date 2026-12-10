import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

import { base, formatting, react } from '../src/index.ts';

const fixturesDir = fileURLToPath(new URL('fixtures/', import.meta.url));

const eslint = new ESLint({
  cwd: fixturesDir,
  overrideConfigFile: true,
  overrideConfig: [
    ...base,
    ...react,
    formatting,
    {
      // Lint in-memory snippets as if they were files of the fixtures project.
      languageOptions: {
        parserOptions: {
          projectService: {
            allowDefaultProject: ['snippet.ts', 'snippet.tsx'],
            defaultProject: `${fixturesDir}tsconfig.json`,
          },
          tsconfigRootDir: fixturesDir,
        },
      },
    },
  ],
});

/**
 * Lints a snippet as a virtual `snippet.ts` or `snippet.tsx` file. Reusing one path per
 * extension keeps the TypeScript default project small and fast.
 */
async function ruleIdsFor(code: string, extension: 'ts' | 'tsx'): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `${fixturesDir}snippet.${extension}` });
  if (result === undefined) {
    throw new Error('ESLint returned no lint result');
  }
  return result.messages.map((message) => message.ruleId ?? `fatal: ${message.message}`);
}

describe('base config', () => {
  it('accepts clean, strictly typed code', async () => {
    const code = [
      'export function add(a: number, b: number): number {',
      '  return a + b;',
      '}',
      '',
    ].join('\n');

    expect(await ruleIdsFor(code, 'ts')).toEqual([]);
  });

  it('rejects explicit any', async () => {
    const code = 'export const parse = (input: any): string => String(input);\n';

    expect(await ruleIdsFor(code, 'ts')).toContain('@typescript-eslint/no-explicit-any');
  });

  it('rejects type assertions without a justified disable comment', async () => {
    const code = 'export const value = JSON.parse("1") as number;\n';

    expect(await ruleIdsFor(code, 'ts')).toContain('@typescript-eslint/consistent-type-assertions');
  });

  it('requires a reason when a rule is disabled', async () => {
    const withoutReason = [
      '// eslint-disable-next-line @typescript-eslint/consistent-type-assertions',
      'export const value = JSON.parse("1") as number;',
      '',
    ].join('\n');
    const withReason = [
      '// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- fixture',
      'export const value = JSON.parse("1") as number;',
      '',
    ].join('\n');

    expect(await ruleIdsFor(withoutReason, 'ts')).toContain(
      '@eslint-community/eslint-comments/require-description',
    );
    expect(await ruleIdsFor(withReason, 'ts')).toEqual([]);
  });

  it('runs type-aware rules such as no-floating-promises', async () => {
    const code = [
      'async function save(): Promise<void> {',
      '  await Promise.resolve();',
      '}',
      'save();',
      '',
    ].join('\n');

    expect(await ruleIdsFor(code, 'ts')).toContain('@typescript-eslint/no-floating-promises');
  });

  it('rejects console output', async () => {
    expect(await ruleIdsFor('console.log("debug");\n', 'ts')).toContain('no-console');
  });
});

describe('react config', () => {
  it('accepts an accessible component', async () => {
    const code = [
      'export function Logo() {',
      '  return <img src="/logo.svg" alt="kandlink" />;',
      '}',
      '',
    ].join('\n');

    expect(await ruleIdsFor(code, 'tsx')).toEqual([]);
  });

  it('rejects images without alternative text', async () => {
    const code = ['export function Logo() {', '  return <img src="/logo.svg" />;', '}', ''].join(
      '\n',
    );

    expect(await ruleIdsFor(code, 'tsx')).toContain('jsx-a11y/alt-text');
  });

  it('rejects conditional hook calls', async () => {
    const code = [
      'import { useState } from "react";',
      'export function Counter({ enabled }: { enabled: boolean }) {',
      '  if (enabled) {',
      '    const [count] = useState(0);',
      '    return <p>{count}</p>;',
      '  }',
      '  return null;',
      '}',
      '',
    ].join('\n');

    expect(await ruleIdsFor(code, 'tsx')).toContain('@eslint-react/rules-of-hooks');
  });
});
