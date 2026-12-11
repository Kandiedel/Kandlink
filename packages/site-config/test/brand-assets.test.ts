import { describe, expect, it } from 'vitest';

import { brandAssetPaths } from '../src/brand-assets.ts';

describe('brandAssetPaths', () => {
  const paths = Object.values(brandAssetPaths);

  it('are unique root-relative paths without a host', () => {
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) {
      expect(path).toMatch(/^\/[a-z0-9/-]+\.(?:ico|svg|png)$/);
    }
  });

  it('keep the favicon and the Apple touch icon at the root, where browsers look for them', () => {
    expect(brandAssetPaths.faviconIco).toBe('/favicon.ico');
    expect(brandAssetPaths.appleTouchIcon).toBe('/apple-touch-icon.png');
  });
});
