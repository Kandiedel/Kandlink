// The files the error pages load: one stylesheet (fonts, design tokens, base styles and the
// page styles), the font files it references and the favicons. Everything is read once at
// startup and served from memory; the stylesheet and fonts carry a content hash in their
// path, so browsers may cache them for good.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Asset {
  readonly body: Uint8Array;
  readonly contentType: string;
  readonly cacheControl: string;
}

export interface PageAssets {
  /** URL path of the stylesheet. */
  readonly stylesheet: string;
  /** URL path of the SVG favicon. */
  readonly favicon: string;
  /** The asset served at a URL path, if any. */
  get(path: string): Asset | undefined;
}

const require = createRequire(import.meta.url);

/** Weights the pages use: body text, the brand name and headings, codes. */
const fontStylesheets = [
  '@fontsource/host-grotesk/400.css',
  '@fontsource/host-grotesk/600.css',
  '@fontsource/host-grotesk/700.css',
  '@fontsource/ibm-plex-mono/400.css',
] as const;

const brandPublic = fileURLToPath(new URL('../../../assets/brand/public/', import.meta.url));
const pageStyles = fileURLToPath(new URL('page.css', import.meta.url));

const immutable = 'public, max-age=31536000, immutable';
/** Favicons keep their names (browsers ask for /favicon.ico); a day is fresh enough. */
const daily = 'public, max-age=86400';

/** `url(./files/x.woff2) format('woff2'), url(./files/x.woff) format('woff')` */
const fontSourcePattern =
  /src: url\(\.\/files\/([\w-]+)\.woff2\) format\('woff2'\), url\(\.\/files\/[\w-]+\.woff\) format\('woff'\);/g;

export async function loadPageAssets(): Promise<PageAssets> {
  const assets = new Map<string, Asset>();
  const add = (name: string, extension: string, body: Uint8Array, contentType: string) => {
    const path = `/assets/${name}.${contentHash(body)}.${extension}`;
    assets.set(path, { body, contentType, cacheControl: immutable });
    return path;
  };

  const fontFaces: string[] = [];
  for (const stylesheet of fontStylesheets) {
    const file = require.resolve(stylesheet);
    const css = await readFile(file, 'utf8');
    const fonts = new Map<string, string>();
    for (const [, name = ''] of css.matchAll(fontSourcePattern)) {
      const body = await readFile(join(dirname(file), 'files', `${name}.woff2`));
      fonts.set(name, add(name, 'woff2', body, 'font/woff2'));
    }
    // Only woff2: every browser that can show the pages reads it.
    fontFaces.push(
      css.replace(
        fontSourcePattern,
        (_match, name: string) => `src: url(${fonts.get(name) ?? ''}) format('woff2');`,
      ),
    );
  }

  const ui = dirname(require.resolve('@kandlink/ui/styles.css'));
  const parts = await Promise.all([
    readFile(join(ui, 'tokens.css'), 'utf8'),
    readFile(join(ui, 'base.css'), 'utf8'),
    readFile(pageStyles, 'utf8'),
  ]);
  const css = new TextEncoder().encode([...fontFaces, ...parts].join('\n'));
  const stylesheet = add('page', 'css', css, 'text/css; charset=utf-8');

  for (const [name, contentType] of [
    ['favicon.svg', 'image/svg+xml'],
    ['favicon.ico', 'image/x-icon'],
  ] as const) {
    assets.set(`/${name}`, {
      body: await readFile(join(brandPublic, name)),
      contentType,
      cacheControl: daily,
    });
  }

  return {
    stylesheet,
    favicon: '/favicon.svg',
    get: (path) => assets.get(path),
  };
}

function contentHash(body: Uint8Array): string {
  return createHash('sha256').update(body).digest('base64url').slice(0, 12);
}
