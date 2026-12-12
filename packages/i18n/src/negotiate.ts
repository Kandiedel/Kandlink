import { defaultLocale, isLocale } from './locales.ts';

import type { Locale } from './locales.ts';

/** Upper bounds that keep parsing cheap for hostile headers; real browsers send far less. */
const maxHeaderLength = 1024;
const maxRanges = 32;

const qualityPattern = /^q=(0(\.\d{0,3})?|1(\.0{0,3})?)$/i;

interface LanguageRange {
  readonly primary: string;
  readonly quality: number;
}

/**
 * Picks the best supported locale for an `Accept-Language` header (RFC 9110 §12.5.4).
 * Only the primary subtag is compared, so `de-AT` matches `de`. Falls back to the default.
 */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  if (acceptLanguage === null || acceptLanguage === undefined) {
    return defaultLocale;
  }
  const ranges = parseAcceptLanguage(acceptLanguage)
    .filter((range) => range.quality > 0)
    .sort((a, b) => b.quality - a.quality);
  for (const { primary } of ranges) {
    if (isLocale(primary)) {
      return primary;
    }
  }
  return defaultLocale;
}

function parseAcceptLanguage(header: string): LanguageRange[] {
  return header
    .slice(0, maxHeaderLength)
    .split(',')
    .slice(0, maxRanges)
    .flatMap((part): LanguageRange[] => {
      const [tag = '', ...parameters] = part.split(';').map((piece) => piece.trim());
      const primary = tag.split('-')[0]?.toLowerCase() ?? '';
      if (primary === '' || primary === '*') {
        return [];
      }
      const qualityParameter = parameters.find((parameter) => /^q=/i.test(parameter));
      if (qualityParameter === undefined) {
        return [{ primary, quality: 1 }];
      }
      return qualityPattern.test(qualityParameter)
        ? [{ primary, quality: Number(qualityParameter.slice(2)) }]
        : [];
    });
}
