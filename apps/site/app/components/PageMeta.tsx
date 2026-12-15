import { brandAssetPaths } from '@kandlink/site-config/brand-assets';

import { useTranslator } from '../lib/i18n.ts';
import { useSite } from '../lib/site.ts';

export interface PageMetaProps {
  /** The page's own title; the brand name follows it. The start page passes none. */
  readonly title?: string | undefined;
  /** The page's path on the website, for the canonical and social links. */
  readonly path: string;
}

/**
 * Title, description, canonical link and social preview of a page. React places these tags
 * in the document head. All absolute URLs come from the configured website origin, never
 * from the request.
 */
export function PageMeta({ title, path }: PageMetaProps) {
  const { t, locale } = useTranslator();
  const site = useSite();
  const fullTitle = title === undefined ? site.brandName : `${title} · ${site.brandName}`;
  const description = t('site.description', { brand: site.brandName });
  const url = new URL(path, site.origin).href;
  return (
    <>
      <title>{fullTitle}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={url} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={site.brandName} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={url} />
      <meta property="og:image" content={new URL(brandAssetPaths.ogImage, site.origin).href} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:locale" content={locale === 'de' ? 'de_DE' : 'en_US'} />
      <meta name="twitter:card" content="summary_large_image" />
    </>
  );
}
