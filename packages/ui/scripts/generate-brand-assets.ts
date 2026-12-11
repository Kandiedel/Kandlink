// Writes the favicons, app icons and the default social image into assets/brand/public/,
// at the public paths defined in the central configuration (@kandlink/site-config).
// Run with `pnpm brand:assets` after the mark or the colours change, then commit the output.
// test/brand-assets.test.ts checks that every file exists with the expected format and size.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { brandAssetPaths } from '@kandlink/site-config';
import sharp from 'sharp';

import { encodeIco, faviconSvg, ogImageSvg, tileSvg } from './brand-assets.ts';

import type { BrandAsset } from '@kandlink/site-config';
import type { TileOptions } from './brand-assets.ts';

const publicRoot = fileURLToPath(new URL('../../../assets/brand/public', import.meta.url));

function write(asset: BrandAsset, content: string | Uint8Array): void {
  const target = `${publicRoot}${brandAssetPaths[asset]}`;
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

async function png(svg: string): Promise<Uint8Array> {
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}

async function tilePng(options: TileOptions): Promise<Uint8Array> {
  return png(tileSvg(options));
}

write('faviconSvg', faviconSvg());

// Small sizes give the mark a larger share of the tile, so it stays legible in browser tabs.
const icoSizes = [16, 32, 48];
const icoImages = await Promise.all(
  icoSizes.map(async (size) => ({
    size,
    png: await tilePng({ size, markShare: 0.68, shape: 'tail' }),
  })),
);
write('faviconIco', encodeIco(icoImages));

// iOS rounds the corners itself and fills transparency with black: full bleed, opaque.
write('appleTouchIcon', await tilePng({ size: 180, markShare: 0.56, shape: 'square' }));
write('icon192', await tilePng({ size: 192, markShare: 0.6, shape: 'tail' }));
write('icon512', await tilePng({ size: 512, markShare: 0.6, shape: 'tail' }));
// Maskable: Android crops to its own shape; the mark stays inside the central safe zone.
write('iconMaskable512', await tilePng({ size: 512, markShare: 0.44, shape: 'square' }));
write('ogImage', await png(ogImageSvg()));
