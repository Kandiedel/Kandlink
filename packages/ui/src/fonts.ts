// Font files worth preloading. Vite resolves the `?url` import to the same hashed asset
// that the @font-face rule in styles/fonts.css points to, so the browser reuses the
// preloaded file instead of fetching it twice.
import hostGroteskLatin400 from '@fontsource/host-grotesk/files/host-grotesk-latin-400-normal.woff2?url';

/**
 * Only the body text face (Host Grotesk 400, latin) is preloaded: it covers most of the
 * first screen. Preloading more weights or subsets would compete with CSS and JavaScript
 * for bandwidth on the first visit.
 */
export const fontPreloads = [{ href: hostGroteskLatin400, type: 'font/woff2' }] as const;
