import { markPaths, markViewBox } from '@kandlink/ui/mark';
import encodeQR from 'qr';

/** Light modules around the symbol, as the QR standard requires (ISO/IEC 18004, 4 modules). */
export const qrQuietZone = 4;

/**
 * Share of the symbol's width kept free for the logo. Error correction level H restores up
 * to 30 % of the codewords; the logo covers about 6 % of the modules, and the tests show
 * that a symbol stays readable even when every module under the logo is wrong.
 */
const logoShare = 0.24;

/** Pixels per module in the SVG's intrinsic size, so that file viewers open it sharply. */
const pixelsPerModule = 8;

const [, , markWidth = 0, markHeight = 0] = markViewBox.split(' ').map(Number);

export interface QrCode {
  /** Number of modules per side, without the quiet zone. */
  readonly size: number;
  /** `true` for a dark module; row by row, without the quiet zone. */
  readonly modules: readonly (readonly boolean[])[];
  /** The square in the centre that holds the logo, in modules. */
  readonly logo: { readonly start: number; readonly size: number };
}

/**
 * The module matrix of `text` at error correction level H, with the square in the centre
 * that the logo replaces. The logo square has an odd size, so it sits exactly in the middle.
 */
export function qrCode(text: string): QrCode {
  // The library always adds a quiet zone; the smallest one is cut off again here.
  const modules = encodeQR(text, 'raw', { ecc: 'high', border: 1 })
    .slice(1, -1)
    .map((row) => row.slice(1, -1));
  const size = modules.length;
  const rounded = Math.round(size * logoShare);
  const logoSize = rounded % 2 === 0 ? rounded + 1 : rounded;
  return { size, modules, logo: { start: (size - logoSize) / 2, size: logoSize } };
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (character) => `&#${String(character.charCodeAt(0))};`);
}

/**
 * The QR code as a standalone SVG: black modules on white with the quiet zone, and the logo
 * mark in black in the centre. Scanners need dark on light, so the code ignores the theme;
 * the mark keeps its shape and proportions and is only scaled.
 */
export function qrCodeSvg(text: string, title: string): string {
  const { size, modules, logo } = qrCode(text);
  const total = size + 2 * qrQuietZone;
  const logoEnd = logo.start + logo.size;
  const inLogo = (x: number, y: number) =>
    x >= logo.start && x < logoEnd && y >= logo.start && y < logoEnd;

  // One path for all dark modules, drawn as horizontal runs to keep the file small.
  const runs: string[] = [];
  modules.forEach((row, y) => {
    let x = 0;
    while (x < size) {
      if (row[x] !== true || inLogo(x, y)) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < size && row[x] === true && !inLogo(x, y)) {
        x += 1;
      }
      const length = x - start;
      runs.push(
        `M${String(start + qrQuietZone)} ${String(y + qrQuietZone)}h${String(length)}v1h-${String(length)}z`,
      );
    }
  });

  // One module of white space around the mark inside the free square.
  const logoHeight = logo.size - 2;
  const scale = logoHeight / markHeight;
  const logoWidth = markWidth * scale;
  const centre = qrQuietZone + size / 2;
  const transform = `translate(${format(centre - logoWidth / 2)} ${format(centre - logoHeight / 2)}) scale(${format(scale)})`;
  const pixels = String(total * pixelsPerModule);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(total)} ${String(total)}" width="${pixels}" height="${pixels}">`,
    `<title>${escapeXml(title)}</title>`,
    `<rect width="${String(total)}" height="${String(total)}" fill="#fff"/>`,
    `<path d="${runs.join('')}" fill="#000" shape-rendering="crispEdges"/>`,
    `<g transform="${transform}" fill="#000">`,
    ...markPaths.map((path) => `<path d="${path}"/>`),
    '</g>',
    '</svg>',
  ].join('');
}

function format(value: number): string {
  return String(Math.round(value * 10_000) / 10_000);
}
