import '@kandlink/ui/styles.css';

import { resolvePreferences } from '@kandlink/i18n';
import { brandAssetPaths } from '@kandlink/site-config/brand-assets';
import { colors } from '@kandlink/ui';
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from 'react-router';

import { siteConfig } from './lib/config.server.ts';
import { usePreferences, useTranslator } from './lib/i18n.ts';
import { securityHeadersMiddleware } from './lib/security.server.ts';

import styles from './root.module.css';

import type { Route } from './+types/root';
import type { Theme } from '@kandlink/i18n';
import type { ReactNode } from 'react';

/** Security headers and the CSP nonce for every response of the app. */
export const middleware: Route.MiddlewareFunction[] = [securityHeadersMiddleware];

export function loader({ request }: Route.LoaderArgs) {
  return {
    preferences: resolvePreferences(request.headers),
    brandName: siteConfig.brand.name,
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
  return <Outlet />;
}

/**
 * Error page for every route: unknown URLs (the catch-all route throws a 404) and failed
 * loaders. Without it React Router's default boundary would log every 404 to the server
 * console. Unexpected errors are still logged by React Router's `handleError`.
 */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const { t } = useTranslator();
  const kind = isRouteErrorResponse(error) && error.status === 404 ? 'notFound' : 'unexpected';
  const title = t(`errorPage.${kind}.title`);
  return (
    <main className={styles.errorPage}>
      <title>{title}</title>
      <h1 className={styles.errorTitle}>{title}</h1>
      <p className={styles.errorText}>{t(`errorPage.${kind}.text`)}</p>
      <a className={styles.errorLink} href="/">
        {t('errorPage.home')}
      </a>
    </main>
  );
}
