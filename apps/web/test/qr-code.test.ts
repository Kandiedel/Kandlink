import { markPaths } from '@kandlink/ui/mark';
import decodeQR from 'qr/decode.js';
import { describe, expect, it } from 'vitest';

import { qrCode, qrCodeSvg, qrQuietZone } from '../app/lib/qr-code.server.ts';

/** Pixels per module of the test images. */
const scale = 4;

/**
 * Renders a module matrix as an RGBA image with the quiet zone, and with every module of the
 * logo square changed by `logo`: the worst case for a scanner is when all of them are wrong.
 */
function render(text: string, logo: 'light' | 'inverted') {
  const { size, modules, logo: square } = qrCode(text);
  const width = (size + 2 * qrQuietZone) * scale;
  const data = new Uint8Array(width * width * 4).fill(255);
  const end = square.start + square.size;
  modules.forEach((row, y) => {
    row.forEach((dark, x) => {
      const inLogo = x >= square.start && x < end && y >= square.start && y < end;
      const shown = inLogo ? logo === 'inverted' && !dark : dark;
      if (!shown) {
        return;
      }
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const offset =
            (((y + qrQuietZone) * scale + dy) * width + (x + qrQuietZone) * scale + dx) * 4;
          data.fill(0, offset, offset + 3);
        }
      }
    });
  });
  return { width, height: width, data };
}

// Short links from the shortest generated code to the longest alias (50 characters).
const shortLinks = [
  'https://example.test/k7xQp2m',
  'https://short.example.test/launch-2027',
  `https://short.example.test/${'a'.repeat(50)}`,
];

describe('QR code', () => {
  it.each(shortLinks)('stays readable with the logo in the centre: %s', (text) => {
    expect(decodeQR(render(text, 'light'))).toBe(text);
    expect(decodeQR(render(text, 'inverted'))).toBe(text);
  });

  it('keeps an odd logo square exactly in the middle', () => {
    for (const text of shortLinks) {
      const { size, logo } = qrCode(text);
      expect(logo.size % 2).toBe(1);
      expect(logo.start * 2 + logo.size).toBe(size);
      expect(logo.size / size).toBeLessThanOrEqual(0.28);
    }
  });

  it('draws black modules on white with the unchanged logo mark in the centre', () => {
    const svg = qrCodeSvg(shortLinks[0] ?? '', 'QR code for <example>');
    const { size } = qrCode(shortLinks[0] ?? '');
    const total = size + 2 * qrQuietZone;
    expect(svg).toMatch(
      new RegExp(
        `^<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(total)} ${String(total)}"`,
      ),
    );
    expect(svg).toContain('<title>QR code for &#60;example&#62;</title>');
    expect(svg).toContain('fill="#fff"');
    for (const path of markPaths) {
      expect(svg).toContain(`<path d="${path}"/>`);
    }
    expect(svg).not.toMatch(/<script|on[a-z]+=|href=/i);
  });
});
