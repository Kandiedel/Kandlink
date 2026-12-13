import { describe, expect, it } from 'vitest';

import { assertWebUrl, escapeHtml, html, SafeHtml } from '../src/html.ts';

describe('html', () => {
  it('escapes every interpolated string', () => {
    const name = `<script>alert("x")</script> & 'y'`;
    expect(html`<p title="${name}">${name}</p>`.value).toBe(
      '<p title="&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;">&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;</p>',
    );
  });

  it('keeps nested fragments and lists of fragments as markup', () => {
    const items = ['a<', 'b>'].map((item) => html`<li>${item}</li>`);
    // Prettier formats html`` templates, so whitespace between tags is not compared.
    expect(
      html`<ul>
        ${items}
      </ul>`.value.replace(/\s+/g, ''),
    ).toBe('<ul><li>a&lt;</li><li>b&gt;</li></ul>');
    expect(html`<p>${html`<b>x</b>`}${3}</p>`.value).toBe('<p><b>x</b>3</p>');
    expect(String(new SafeHtml('<b>'))).toBe('<b>');
    expect(escapeHtml('plain')).toBe('plain');
  });
});

describe('assertWebUrl', () => {
  it('accepts web addresses only', () => {
    expect(assertWebUrl('https://app.example.com/login')).toBe('https://app.example.com/login');
    expect(() => assertWebUrl('javascript:alert(1)')).toThrow(TypeError);
    expect(() => assertWebUrl('/login')).toThrow(TypeError);
  });
});
