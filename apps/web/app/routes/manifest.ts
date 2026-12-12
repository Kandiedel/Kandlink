import { brandAssetPaths } from '@kandlink/site-config/brand-assets';
import { colors, fallbackTheme } from '@kandlink/ui';

import { siteConfig } from '../lib/config.server.ts';

/** Web app manifest, built from the central configuration so the brand changes in one place. */
export function loader() {
  const background = colors[fallbackTheme].bg;
  const manifest = {
    id: '/',
    name: siteConfig.brand.name,
    short_name: siteConfig.brand.name,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: background,
    theme_color: background,
    icons: [
      { src: brandAssetPaths.icon192, sizes: '192x192', type: 'image/png' },
      { src: brandAssetPaths.icon512, sizes: '512x512', type: 'image/png' },
      {
        src: brandAssetPaths.iconMaskable512,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: {
      'Content-Type': 'application/manifest+json',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
