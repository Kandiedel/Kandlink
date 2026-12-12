import type { RouterContext, ServerBuild } from 'react-router';

export function isServerBuild(module: object): module is ServerBuild {
  return 'routes' in module && 'entry' in module && 'assets' in module;
}

/**
 * The context object the app reads the client address from. It must be the instance from
 * the build itself (exported by entry.server.tsx): a separately imported copy would be a
 * different key, and the app would never see the value.
 */
export function clientAddressContextOf(build: ServerBuild): RouterContext<string | null> {
  const entryModule: object = build.entry.module;
  const context = 'clientAddressContext' in entryModule ? entryModule.clientAddressContext : null;
  if (!isRouterContext(context)) {
    throw new TypeError('entry.server.tsx must export clientAddressContext');
  }
  return context;
}

function isRouterContext(value: unknown): value is RouterContext<string | null> {
  return typeof value === 'object' && value !== null && 'defaultValue' in value;
}
