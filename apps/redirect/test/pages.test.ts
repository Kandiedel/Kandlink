import { describe, expect, it } from 'vitest';

import { escapeHtml, html } from '../src/html.ts';
import { pageKinds, renderPage } from '../src/pages.ts';

import { assets, site } from './support.ts';

describe('html', () => {
  it('escapes every interpolated string', () => {
    expect(html`<p title="${`"><script>`}">${"<b>&'"}</p>`.value).toBe(
      '<p title="&quot;&gt;&lt;script&gt;">&lt;b&gt;&amp;&#39;</p>',
    );
  });

  it('keeps nested markup and drops null', () => {
    const items = [html`<li>a</li>`, html`<li>b</li>`];
    expect(html`${items}${null}`.value).toBe('<li>a</li><li>b</li>');
    expect(escapeHtml('plain')).toBe('plain');
  });
});

describe('renderPage', () => {
  it.each(pageKinds)('renders the %s page in both languages', (kind) => {
    for (const locale of ['en', 'de'] as const) {
      const page = renderPage({ kind, locale, site, assets, code: 'launch' });
      expect(page).toMatch(/^<!doctype html>/);
      expect(page).toContain(`<html lang="${locale}">`);
      expect(page).not.toMatch(/redirect\.\w+/);
    }
  });

  it('shows the short link only when there is a code', () => {
    const withCode = renderPage({ kind: 'notFound', locale: 'en', site, assets, code: 'launch' });
    const withoutCode = renderPage({ kind: 'notFound', locale: 'en', site, assets, code: null });
    expect(withCode).toContain('<p class="code" translate="no">short.example/launch</p>');
    expect(withoutCode).not.toContain('class="code"');
  });

  it('marks the brand graphic as decoration', () => {
    const page = renderPage({ kind: 'expired', locale: 'en', site, assets, code: null });
    expect(page).toContain('aria-hidden="true"');
    expect(page).toContain('<span class="name">brand</span>');
  });
});

describe('page assets', () => {
  it('bundles fonts, tokens and page styles into one stylesheet with woff2 fonts from this host', () => {
    const stylesheet = assets.get(assets.stylesheet);
    expect(assets.stylesheet).toMatch(/^\/assets\/page\.[\w-]+\.css$/);
    const css = new TextDecoder().decode(stylesheet?.body);
    const fonts = [...css.matchAll(/url\((\/assets\/[^)]+\.woff2)\)/g)].map(([, path]) => path);
    expect(fonts.length).toBeGreaterThanOrEqual(4);
    for (const font of fonts) {
      expect(assets.get(font ?? '')?.contentType).toBe('font/woff2');
    }
    expect(css).not.toContain('./files/');
    expect(css).toContain('prefers-color-scheme');
    expect(css).toContain('.ticket');
  });

  it('serves both favicons', () => {
    expect(assets.get(assets.favicon)?.contentType).toBe('image/svg+xml');
    expect(assets.get('/favicon.ico')).toBeDefined();
  });
});
