import { buildContext } from '@kandlink/server/react-router';

import type { AuthServices } from '../app/lib/session.server.ts';
import type { RateLimiter } from '@kandlink/rate-limit';
import type { RouterContext, ServerBuild } from 'react-router';

/** Context objects through which the server hands request-independent services to the app. */
export interface AppContexts {
  readonly clientAddress: RouterContext<string | null>;
  readonly rateLimiter: RouterContext<RateLimiter | null>;
  readonly authServices: RouterContext<AuthServices | null>;
}

/** The context objects exported by entry.server.tsx (see `buildContext`). */
export function appContextsOf(build: ServerBuild): AppContexts {
  return {
    clientAddress: buildContext(build, 'clientAddressContext'),
    rateLimiter: buildContext(build, 'rateLimiterContext'),
    authServices: buildContext(build, 'authServicesContext'),
  };
}
