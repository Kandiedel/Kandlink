// eslint-plugin-jsx-a11y ships no type definitions, and @types/eslint-plugin-jsx-a11y
// pulls in a second copy of ESLint 9. Only the part of the API used here is declared.
declare module 'eslint-plugin-jsx-a11y' {
  import type { ESLint, Linter } from 'eslint';

  const plugin: ESLint.Plugin & {
    flatConfigs: Record<'recommended' | 'strict', Linter.Config>;
  };
  export default plugin;
}
