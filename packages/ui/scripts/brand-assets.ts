// Pure builders for the brand assets: SVG sources for every icon and the social image, and an
// ICO container. scripts/generate-brand-assets.ts rasterises and writes them.
import { markAspectRatio, markPaths } from '../src/brand/mark.ts';
import { colors } from '../src/tokens/colors.ts';

const MARK_HEIGHT = 519.03;

/** Colours of the opaque icon tiles: the default (dark) theme, logo in the text colour. */
export const tileColors = {
  background: colors.dark.bg,
  mark: colors.dark.text,
} as const;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** The mark scaled to `height` px with its top-left corner at (x, y). */
function placedMark(x: number, y: number, height: number, fill: string): string {
  const scale = round(height / MARK_HEIGHT);
  const paths = markPaths.map((d) => `<path d="${d}"/>`).join('');
  return `<g transform="translate(${String(round(x))} ${String(round(y))}) scale(${String(scale)})" fill="${fill}">${paths}</g>`;
}

/** The mark centred in a square of `size`, taking `share` of the height. */
function centredMark(size: number, share: number, fill: string): string {
  const height = size * share;
  const width = height * markAspectRatio;
  return placedMark((size - width) / 2, (size - height) / 2, height, fill);
}

/**
 * favicon.svg: the bare mark, dark on light browser chrome and light on dark chrome. The
 * colours come from the themes' text colours; the logo itself never changes.
 */
export function faviconSvg(): string {
  const paths = markPaths.map((d) => `<path d="${d}"/>`).join('');
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-28 0 519.03 519.03">',
    `<style>path{fill:${colors.light.text}}@media (prefers-color-scheme:dark){path{fill:${colors.dark.text}}}</style>`,
    paths,
    '</svg>',
    '',
  ].join('\n');
}

export interface TileOptions {
  readonly size: number;
  /** Share of the tile height taken by the mark. */
  readonly markShare: number;
  /**
   * `tail`: transparent corners with the brand's tail radius (three round corners, one
   * almost square). `square`: full bleed, for platforms that apply their own mask.
   */
  readonly shape: 'tail' | 'square';
}

/** An opaque icon tile with the mark centred on it. */
export function tileSvg({ size, markShare, shape }: TileOptions): string {
  const s = String(size);
  const background =
    shape === 'square'
      ? `<rect width="${s}" height="${s}" fill="${tileColors.background}"/>`
      : tailRect(size);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">${background}${centredMark(size, markShare, tileColors.mark)}</svg>`;
}

/** Square with radius 22 % on three corners and 5 % on the bottom left (radius-tail). */
function tailRect(size: number): string {
  const r = round(size * 0.22);
  const t = round(size * 0.05);
  const n = String(size);
  const d = [
    `M${String(r)} 0`,
    `H${String(size - r)}`,
    `A${String(r)} ${String(r)} 0 0 1 ${n} ${String(r)}`,
    `V${String(size - r)}`,
    `A${String(r)} ${String(r)} 0 0 1 ${String(size - r)} ${n}`,
    `H${String(t)}`,
    `A${String(t)} ${String(t)} 0 0 1 0 ${String(size - t)}`,
    `V${String(r)}`,
    `A${String(r)} ${String(r)} 0 0 1 ${String(r)} 0`,
    'Z',
  ].join('');
  return `<path d="${d}" fill="${tileColors.background}"/>`;
}

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

/**
 * Default social image (1200 x 630): three lines converge in one accent point next to the
 * mark, the motif of the design. No text: the platforms show title and site name with it.
 */
export function ogImageSvg(): string {
  const theme = colors.dark;
  const middle = OG_HEIGHT / 2;
  const point = 600;
  const markHeight = 300;
  const lines = [
    `M0 120C260 120 380 ${String(middle)} ${String(point)} ${String(middle)}`,
    `M0 ${String(middle)}H${String(point)}`,
    `M0 510C260 510 380 ${String(middle)} ${String(point)} ${String(middle)}`,
  ].join('');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(OG_WIDTH)}" height="${String(OG_HEIGHT)}" viewBox="0 0 ${String(OG_WIDTH)} ${String(OG_HEIGHT)}">`,
    `<rect width="${String(OG_WIDTH)}" height="${String(OG_HEIGHT)}" fill="${theme.bg}"/>`,
    `<path d="${lines}" fill="none" stroke="${theme.faint}" stroke-width="5"/>`,
    `<circle cx="${String(point)}" cy="${String(middle)}" r="16" fill="${theme.accent}"/>`,
    placedMark(720, middle - markHeight / 2, markHeight, theme.text),
    '</svg>',
  ].join('');
}

export interface IcoImage {
  readonly size: number;
  readonly png: Uint8Array;
}

/** Packs PNG images into one ICO file (PNG-compressed entries, supported since Windows Vista). */
export function encodeIco(images: readonly IcoImage[]): Uint8Array {
  const headerSize = 6;
  const entrySize = 16;
  const total =
    headerSize + entrySize * images.length + images.reduce((sum, i) => sum + i.png.length, 0);
  const buffer = new Uint8Array(total);
  const view = new DataView(buffer.buffer);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, images.length, true);
  let offset = headerSize + entrySize * images.length;
  images.forEach((image, index) => {
    if (image.size < 1 || image.size > 256) {
      throw new RangeError(`ICO images must be 1 to 256 px, got ${String(image.size)}`);
    }
    const entry = headerSize + entrySize * index;
    const dimension = image.size === 256 ? 0 : image.size;
    view.setUint8(entry, dimension);
    view.setUint8(entry + 1, dimension);
    view.setUint8(entry + 2, 0); // no palette
    view.setUint8(entry + 3, 0); // reserved
    view.setUint16(entry + 4, 1, true); // colour planes
    view.setUint16(entry + 6, 32, true); // bits per pixel
    view.setUint32(entry + 8, image.png.length, true);
    view.setUint32(entry + 12, offset, true);
    buffer.set(image.png, offset);
    offset += image.png.length;
  });
  return buffer;
}
