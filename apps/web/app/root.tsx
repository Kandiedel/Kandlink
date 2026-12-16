import '@kandlink/ui/styles.css';

import { readCookie, resolvePreferences } from '@kandlink/i18n';
import { brandAssetPaths } from '@kandlink/site-config/brand-assets';
import { colors } from '@kandlink/ui';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteLoaderData } from 'react-router';

import { ErrorPage } from './components/ErrorPage.tsx';
import { errorBrandName, errorView } from './lib/errors.ts';

import { siteConfig } from './lib/config.server.ts';
import { csrfMiddleware, csrfTokenContext } from './lib/csrf.server.ts';
import { usePreferences } from './lib/i18n.ts';
import { isTimeZone } from './lib/local-time.ts';
import { rateLimitMiddleware } from './lib/rate-limit.server.ts';
import { securityHeadersMiddleware } from './lib/security.server.ts';
import { authServicesContext, currentUser, sessionMiddleware } from './lib/session.server.ts';
import { timeZoneCookieName, useRememberTimeZone } from './lib/time-zone.ts';

import type { Route } from './+types/root';
import type { Theme } from '@kandlink/i18n';
import type { ReactNode } from 'react';

/**
 * Runs for every request, in this order: security headers and the CSP nonce (outermost, so
 * even rejected requests get them), the rate limit for state-changing requests (before
 * anything reads their body), the session, then the CSRF check (its token is bound to the
 * session).
 */
export const middleware: Route.MiddlewareFunction[] = [
  securityHeadersMiddleware,
  ...rateLimitMiddleware,
  sessionMiddleware,
  csrfMiddleware,
];

/** The zone an earlier visit left in a cookie, if it is a real one. */
function rememberedTimeZone(request: Request): string | null {
  const value = readCookie(request.headers.get('cookie'), timeZoneCookieName);
  if (value === undefined) {
    return null;
  }
  try {
    const zone = decodeURIComponent(value);
    return isTimeZone(zone) ? zone : null;
  } catch {
    return null;
  }
}

/**
 * How many links the signed-in user has, for the navigation on every page, so it never
 * changes from one page to the next. `null` for visitors who are not signed in.
 */
async function countLinks(context: Route.LoaderArgs['context']): Promise<number | null> {
  const user = currentUser(context);
  const services = context.get(authServicesContext);
  if (user === null || services === null) {
    return null;
  }
  const slice = await services.links.listSlice(user, {
    search: null,
    state: 'all',
    sort: 'newest',
    offset: 0,
    limit: 1,
  });
  return slice.total;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  return {
    timeZone: rememberedTimeZone(request),
    linkCount: await countLinks(context),
    preferences: resolvePreferences(request.headers),
    brandName: siteConfig.brand.name,
    csrfToken: context.get(csrfTokenContext),
    // For the website's header and footer on the pages for signed-out visitors.
    site: {
      origin: siteConfig.origins.site,
      parentName: siteConfig.brand.parentName,
      parentUrl: siteConfig.brand.parentUrl,
    },
  };
}

export const links: Route.LinksFunction = () => [
  { rel: 'icon', href: brandAssetPaths.faviconIco, sizes: '32x32' },
  { rel: 'icon', href: brandAssetPaths.faviconSvg, type: 'image/svg+xml' },
  { rel: 'apple-touch-icon', href: brandAssetPaths.appleTouchIcon },
  { rel: 'manifest', href: '/manifest.webmanifest' },
  // No font preloads here: a preload only helps when the first screen of every page uses
  // that face, otherwise the browser warns that it was not used. Pages whose first screen
  // shows body text add `fontPreloadLinks()` from @kandlink/ui/fonts to their own `links`.
];

/**
 * The document shell. `lang` and `data-theme` come from the request's cookies, so the very
 * first paint already has the right language and colours: no script, no flash. The theme
 * `system` is resolved by the stylesheet through `prefers-color-scheme`.
 */
export function Layout({ children }: { readonly children: ReactNode }) {
  const { locale, theme } = usePreferences();
  return (
    <html lang={locale} data-theme={theme}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <ColorSchemeMeta theme={theme} />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

/** Tells the browser which colours to use for its own UI (scrollbars, address bar). */
function ColorSchemeMeta({ theme }: { readonly theme: Theme }) {
  if (theme === 'system') {
    return (
      <>
        <meta name="color-scheme" content="dark light" />
        <meta name="theme-color" content={colors.dark.bg} media="(prefers-color-scheme: dark)" />
        <meta name="theme-color" content={colors.light.bg} media="(prefers-color-scheme: light)" />
      </>
    );
  }
  return (
    <>
      <meta name="color-scheme" content={theme} />
      <meta name="theme-color" content={colors[theme].bg} />
    </>
  );
}

export default function App() {
  useRememberTimeZone();
  return <Outlet />;
}

/**
 * Error page for every route: unknown URLs (the catch-all route throws a 404), rejected
 * requests and failed loaders or actions. It never shows error details. Without it React
 * Router's default boundary would also log every 404 to the server console; unexpected
 * errors are logged by `handleError` in entry.server.tsx.
 */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const brandName = useRouteLoaderData<typeof loader>('root')?.brandName ?? errorBrandName(error);
  return <ErrorPage {...errorView(error)} brandName={brandName} />;
}
