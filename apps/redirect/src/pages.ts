import { getTranslator } from '@kandlink/i18n';
import { markPaths, markViewBox } from '@kandlink/ui/mark';

import { html } from './html.ts';

import type { PageAssets } from './assets.ts';
import type { Locale } from '@kandlink/i18n';
import type { SiteConfig } from '@kandlink/site-config';

export const pageKinds = [
  'notFound',
  'expired',
  'disabled',
  'blocked',
  'tooManyRequests',
  'unavailable',
] as const;

export type PageKind = (typeof pageKinds)[number];

export const pageStatus: Readonly<Record<PageKind, number>> = {
  notFound: 404,
  expired: 410,
  // A paused link can come back, so it is not "gone".
  disabled: 404,
  // Blocked for good, as far as visitors can tell.
  blocked: 410,
  tooManyRequests: 429,
  unavailable: 503,
};

export interface PageOptions {
  readonly kind: PageKind;
  readonly locale: Locale;
  readonly site: SiteConfig;
  readonly assets: PageAssets;
  /** The short code the visitor asked for; shown only when it is a valid code. */
  readonly code: string | null;
}

const mark = html`<svg
  class="mark"
  xmlns="http://www.w3.org/2000/svg"
  viewBox="${markViewBox}"
  fill="currentColor"
  focusable="false"
  aria-hidden="true"
>
  ${markPaths.map((path) => html`<path d="${path}" />`)}
</svg>`;

/**
 * An error page of the redirect service: the brand, a ticket with the status and the short
 * link, what happened, a way to the product website and one to report the link. No scripts,
 * no cookies; light or dark follows the system setting.
 */
export function renderPage({ kind, locale, site, assets, code }: PageOptions): string {
  const { t } = getTranslator(locale);
  const title = t(`redirect.${kind}.title`);
  const brandName = site.brand.name;
  const shortLink = code === null ? null : `${site.hosts.shortLink}/${code}`;
  const reportUrl = new URL('/report', site.origins.app);
  if (code !== null) {
    reportUrl.searchParams.set('code', code);
  }
  return html`<!doctype html>
    <html lang="${locale}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>${title} · ${brandName}</title>
        <link rel="stylesheet" href="${assets.stylesheet}" />
        <link rel="icon" href="${assets.favicon}" type="image/svg+xml" />
      </head>
      <body>
        <main class="page">
          <a class="brand" href="${site.origins.site}"
            >${mark}<span class="name">${brandName.toLowerCase()}</span></a
          >
          <section class="ticket" aria-labelledby="title">
            <p class="status">
              ${pageStatus[kind]}${shortLink === null ? null : html` · ${t('redirect.shortLink')}`}
            </p>
            ${shortLink === null ? null : html`<p class="code" translate="no">${shortLink}</p>`}
            <div class="tear" aria-hidden="true"></div>
            <h1 id="title" class="title">${title}</h1>
            <p class="body">${t(`redirect.${kind}.body`)}</p>
          </section>
          <div class="actions">
            <a class="home" href="${site.origins.site}">${t('redirect.home', { brandName })}</a>
            <a class="report text-action" href="${reportUrl.href}">${t('redirect.report')}</a>
          </div>
        </main>
      </body>
    </html> `.value;
}
