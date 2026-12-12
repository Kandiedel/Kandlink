import '@kandlink/ui/styles.css';

import { resolvePreferences } from '@kandlink/i18n';
import { brandAssetPaths } from '@kandlink/site-config/brand-assets';
import { colors } from '@kandlink/ui';
import { fontPreloads } from '@kandlink/ui/fonts';
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from 'react-router';

import { siteConfig } from './lib/config.server.ts';
import { usePreferences } from './lib/i18n.ts';

import type { Route } from './+types/root';
import type { Theme } from '@kandlink/i18n';
import type { ReactNode } from 'react';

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
  // Fetch the body font together with the HTML instead of after the stylesheet, so the
  // first visit does not briefly show the fallback font. Fonts always need crossorigin.
  ...fontPreloads.map(
    ({ href, type }) =>
      ({ rel: 'preload', href, as: 'font', type, crossOrigin: 'anonymous' }) as const,
  ),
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
