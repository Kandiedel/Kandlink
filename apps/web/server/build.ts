import type { AuthServices } from '../app/lib/session.server.ts';
import type { RateLimiter } from '@kandlink/rate-limit';
import type { RouterContext, ServerBuild } from 'react-router';

export function isServerBuild(module: object): module is ServerBuild {
  return 'routes' in module && 'entry' in module && 'assets' in module;
}

/** Context objects through which the server hands request-independent services to the app. */
export interface AppContexts {
  readonly clientAddress: RouterContext<string | null>;
  readonly rateLimiter: RouterContext<RateLimiter | null>;
  readonly authServices: RouterContext<AuthServices | null>;
}

/**
 * The context objects must be the instances from the build itself (exported by
 * entry.server.tsx): a separately imported copy would be a different key, and the app
 * would never see the values.
 */
export function appContextsOf(build: ServerBuild): AppContexts {
  return {
    clientAddress: contextExport(build, 'clientAddressContext'),
    rateLimiter: contextExport(build, 'rateLimiterContext'),
    authServices: contextExport(build, 'authServicesContext'),
  };
}

function contextExport<T>(build: ServerBuild, name: string): RouterContext<T> {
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
