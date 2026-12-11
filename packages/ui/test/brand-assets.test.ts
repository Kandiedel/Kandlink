import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { brandAssetPaths } from '@kandlink/site-config';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { encodeIco, faviconSvg, OG_HEIGHT, OG_WIDTH } from '../scripts/brand-assets.ts';

import type { BrandAsset } from '@kandlink/site-config';

const publicRoot = fileURLToPath(new URL('../../../assets/brand/public', import.meta.url));

function read(asset: BrandAsset): Buffer {
  return readFileSync(`${publicRoot}${brandAssetPaths[asset]}`);
}

/** Alpha of the top-left pixel: 0 for tiles with rounded corners, 255 for full-bleed ones. */
async function cornerAlpha(asset: BrandAsset): Promise<number> {
  const { data } = await sharp(read(asset))
    .ensureAlpha()
    .extract({ left: 0, top: 0, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data[3] ?? -1;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('generated brand assets (run `pnpm brand:assets` after changes)', () => {
  it('has an up-to-date favicon.svg that follows the browser colour scheme', () => {
    const svg = read('faviconSvg').toString('utf8');
    expect(svg).toBe(faviconSvg());
    expect(svg).toContain('prefers-color-scheme:dark');
  });

  it.each([
    ['appleTouchIcon', 180, 255],
    ['icon192', 192, 0],
    ['icon512', 512, 0],
    ['iconMaskable512', 512, 255],
  ] as const)('%s is a %i px PNG (corner alpha %i)', async (asset, size, alpha) => {
    const metadata = await sharp(read(asset)).metadata();
    expect(metadata.format).toBe('png');
    expect([metadata.width, metadata.height]).toEqual([size, size]);
    expect(await cornerAlpha(asset)).toBe(alpha);
  });

  it('has a 1200 x 630 social image', async () => {
    const metadata = await sharp(read('ogImage')).metadata();
    expect(metadata.format).toBe('png');
    expect([metadata.width, metadata.height]).toEqual([OG_WIDTH, OG_HEIGHT]);
  });

  it('packs 16, 32 and 48 px PNG images into favicon.ico', () => {
    const ico = read('faviconIco');
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, index) => {
      const entry = 6 + index * 16;
      const offset = ico.readUInt32LE(entry + 12);
      expect([...ico.subarray(offset, offset + 8)]).toEqual(PNG_SIGNATURE);
      return ico.readUInt8(entry);
    });
    expect(sizes).toEqual([16, 32, 48]);
  });
});

describe('encodeIco', () => {
  it('writes the header, one directory entry per image and the image data', () => {
    const ico = Buffer.from(
      encodeIco([
        { size: 16, png: new Uint8Array([1, 2]) },
        { size: 256, png: new Uint8Array([3]) },
      ]),
    );
    expect([...ico.subarray(0, 6)]).toEqual([0, 0, 1, 0, 2, 0]);
    expect(ico.readUInt8(6)).toBe(16);
    expect(ico.readUInt8(22)).toBe(0); // 256 px is stored as 0
    expect(ico.readUInt32LE(6 + 8)).toBe(2);
    expect(ico.readUInt32LE(6 + 12)).toBe(38);
    expect([...ico.subarray(38)]).toEqual([1, 2, 3]);
  });

  it('rejects sizes the format cannot store', () => {
    expect(() => encodeIco([{ size: 300, png: new Uint8Array() }])).toThrow(RangeError);
  });
});
