import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { markPaths, markViewBox } from '../src/brand/mark.ts';

const svg = readFileSync(
  new URL('../../../assets/brand/kandlink-mark.svg', import.meta.url),
  'utf8',
);

describe('logo mark geometry', () => {
  it('matches the approved SVG master in assets/brand', () => {
    const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1];
    const paths = [...svg.matchAll(/<path d="([^"]+)"/g)].map((match) => match[1]);
    expect(viewBox).toBe(markViewBox);
    expect(paths).toEqual([...markPaths]);
  });

  it('consists of exactly three closed paths that meet in one point', () => {
    expect(markPaths).toHaveLength(3);
    for (const path of markPaths) {
      expect(path.endsWith('Z')).toBe(true);
    }
    const meetingPoints = markPaths.map((path) => /[ML]204 259(?=[LAZ])/.test(path));
    expect(meetingPoints).toEqual([true, true, true]);
  });
});
