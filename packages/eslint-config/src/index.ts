import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import eslintReact from '@eslint-react/eslint-plugin';
import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import type { Linter } from 'eslint';

export type FlatConfig = Linter.Config;

const TS_FILES = ['**/*.{ts,tsx,mts,cts}'];
const REACT_FILES = ['**/*.{tsx,jsx}'];

/** Paths that never contain hand-written source code. */
export const ignores: FlatConfig = {
  name: 'kandlink/ignores',
  ignores: [
    '**/node_modules/',
    '**/dist/',
    '**/build/',
    '**/coverage/',
    '**/.react-router/',
    '**/playwright-report/',
    '**/test-results/',
  ],
};

/**
 * Strict, type-aware rules for all TypeScript code (Node.js and browser).
 * Uses the TypeScript project service, so every linted file must belong to a tsconfig.
 */
export const base: FlatConfig[] = [
  ignores,
  {
    name: 'kandlink/linter-options',
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
      reportUnusedInlineConfigs: 'error',
    },
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  comments.recommended,
  {
    name: 'kandlink/typescript',
    files: TS_FILES,
    languageOptions: {
      parserOptions: { projectService: true },
      globals: { ...globals.node },
    },
    rules: {
      // Every type assertion needs an explicit, justified eslint-disable comment.
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'separate-type-imports' },
      ],
      '@typescript-eslint/consistent-type-exports': 'error',
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'all' },
      ],
      // React Router signals HTTP responses by throwing `data()` or a `Response` from loaders
      // and actions; everything else that is thrown must be an Error.
      '@typescript-eslint/only-throw-error': [
        'error',
        {
          allow: [
            { from: 'lib', name: 'Response' },
            { from: 'package', package: 'react-router', name: 'DataWithResponseInit' },
          ],
        },
      ],
      '@typescript-eslint/prefer-promise-reject-errors': 'error',
      // Disabling a rule is allowed only with a written reason ("-- because ...").
      '@eslint-community/eslint-comments/require-description': [
        'error',
        { ignore: ['eslint-enable'] },
      ],
      '@eslint-community/eslint-comments/no-unlimited-disable': 'error',
      // Output goes through the structured logger, never the console.
      'no-console': 'error',
      eqeqeq: ['error', 'always'],
      'no-implicit-coercion': 'error',
      'no-param-reassign': 'error',
      'object-shorthand': 'error',
      'prefer-template': 'error',
    },
  },
];

/**
 * React rules layered on top of `base`. `@eslint-react` covers components and hooks
 * (including rules-of-hooks and exhaustive-deps); `jsx-a11y` covers accessibility.
 */
export const react: FlatConfig[] = [
  {
    ...eslintReact.configs['recommended-type-checked'],
    name: 'kandlink/react',
    files: REACT_FILES,
  },
  {
    ...jsxA11y.flatConfigs.strict,
    name: 'kandlink/jsx-a11y',
    files: REACT_FILES,
    languageOptions: {
      ...jsxA11y.flatConfigs.strict.languageOptions,
      globals: { ...globals.browser },
    },
  },
];

/** Must come last: turns off rules that conflict with Prettier formatting. */
export const formatting: FlatConfig = { ...prettier, name: 'kandlink/prettier' };
