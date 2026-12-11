/**
 * Public URL paths of the brand assets (favicons, app icons, default social image). Every app
 * serves the files generated into `assets/brand/public/` under these paths; the files are
 * created by `pnpm brand:assets` (packages/ui/scripts/generate-brand-assets.ts).
 */
export const brandAssetPaths = {
  faviconIco: '/favicon.ico',
  faviconSvg: '/favicon.svg',
  appleTouchIcon: '/apple-touch-icon.png',
  icon192: '/icons/icon-192.png',
  icon512: '/icons/icon-512.png',
  iconMaskable512: '/icons/icon-maskable-512.png',
  ogImage: '/og/default.png',
} as const;

export type BrandAsset = keyof typeof brandAssetPaths;
