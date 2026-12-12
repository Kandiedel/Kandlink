// Font files worth preloading. Vite resolves the `?url` import to the same URL that the
// @font-face rule in styles/fonts.css points to (the hashed asset in a build, the /@fs/ path
// in dev), so the browser reuses the preloaded file instead of fetching it twice.
import hostGroteskLatin400 from '@fontsource/host-grotesk/files/host-grotesk-latin-400-normal.woff2?url';

/**
 * The body text face (Host Grotesk 400, latin). Preload it only on pages whose first screen
 * shows body text: a preloaded font that no visible text uses is wasted bandwidth, and the
 * browser warns about it ("preloaded but not used within a few seconds").
 */
export const fontPreloads = [{ href: hostGroteskLatin400, type: 'font/woff2' }] as const;

/** `<link rel="preload">` descriptors for a route's `links` export. Fonts need crossorigin. */
export function fontPreloadLinks() {
  return fontPreloads.map(
    ({ href, type }) =>
      ({ rel: 'preload', href, as: 'font', type, crossOrigin: 'anonymous' }) as const,
  );
}
