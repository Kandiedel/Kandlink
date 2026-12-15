import type { RouterContext, ServerBuild } from 'react-router';

export function isServerBuild(module: unknown): module is ServerBuild {
  return (
    typeof module === 'object' &&
    module !== null &&
    'routes' in module &&
    'entry' in module &&
    'assets' in module
  );
}

/** The module Vite or the production build produced, checked before it is used. */
export function toServerBuild(module: unknown): ServerBuild {
  if (!isServerBuild(module)) {
    throw new TypeError('The React Router server build is missing or invalid');
  }
  return module;
}

/**
 * A context object exported by the app's `entry.server.tsx`. It must be the instance from the
 * build itself: a separately imported copy would be a different key, and the app would never
 * see the value the server sets.
 */
export function buildContext<T>(build: ServerBuild, name: string): RouterContext<T> {
  const entryModule: object = build.entry.module;
  const context: unknown = name in entryModule ? Reflect.get(entryModule, name) : null;
  if (!isRouterContext<T>(context)) {
    throw new TypeError(`entry.server.tsx must export ${name}`);
  }
  return context;
}

function isRouterContext<T>(value: unknown): value is RouterContext<T> {
  return typeof value === 'object' && value !== null && 'defaultValue' in value;
}
