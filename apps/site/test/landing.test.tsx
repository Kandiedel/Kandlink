import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { apiExample, sampleCode, shorteningExample } from '../app/lib/landing.ts';
import { slot, withSlots } from '../app/lib/slots.tsx';

describe('shorteningExample', () => {
  it('counts both addresses without the scheme and rounds the saving', () => {
    const example = shorteningExample('ex.ample');
    expect(example.path).toBe('example.org/blog/2026/12/how-we-rebuilt-our-newsletter');
    expect(example.query).toBe('?utm_source=newsletter&utm_medium=email&utm_campaign=winter');
    expect(example.longLength).toBe(113);
    expect(example.shortLink).toBe(`ex.ample/${sampleCode}`);
    expect(example.shortLength).toBe(16);
    expect(example.percentSaved).toBe(86);
  });

  it('keeps a port of a local short link domain', () => {
    expect(shorteningExample('short.localhost:5176').shortLink).toBe(
      `short.localhost:5176/${sampleCode}`,
    );
  });
});

describe('apiExample', () => {
  it('uses the API origin, the key prefix and the short link origin', () => {
    expect(
      apiExample({
        apiOrigin: 'https://api.ex.ample',
        apiKeyPrefix: 'xy',
        shortLinkOrigin: 'https://ex.ample',
      }),
    ).toEqual({
      endpoint: 'https://api.ex.ample/v1/links',
      maskedKey: 'xy_••••••••_••••',
      shortUrl: `https://ex.ample/${sampleCode}`,
    });
  });
});

describe('withSlots', () => {
  it('puts elements where the translated sentence has its slots', () => {
    const text = `Copy it with ${slot('key')} or as ${slot('format')}.`;
    const markup = renderToStaticMarkup(
      <p>{withSlots(text, { key: <kbd>c</kbd>, format: <code>SVG</code> })}</p>,
    );
    expect(markup).toBe('<p>Copy it with <kbd>c</kbd> or as <code>SVG</code>.</p>');
  });

  it('keeps text without slots as it is', () => {
    expect(renderToStaticMarkup(<p>{withSlots('Plain text.', {})}</p>)).toBe('<p>Plain text.</p>');
  });

  it('refuses a slot without an element', () => {
    expect(() => withSlots(`Press ${slot('key')}.`, {})).toThrow('No element for the slot "key"');
  });
});
