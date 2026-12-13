import { getTranslator } from '@kandlink/i18n';

import { accountExistsLayout } from './templates/account-exists.ts';
import { renderLayout } from './templates/layout.ts';

import type { MailBrand } from './templates/brand.ts';
import type { MailLayout } from './templates/layout.ts';
import type { MailContent, MailKind, MailRenderer } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

type Template<Kind extends MailKind> = (
  content: Extract<MailContent, { kind: Kind }>,
  translator: AppTranslator,
  brand: MailBrand,
) => Omit<MailLayout, 'footer'>;

const templates: { readonly [Kind in MailKind]: Template<Kind> } = {
  account_exists: accountExistsLayout,
};

/** Renders every kind of account mail in the requested language. */
export function createMailRenderer(brand: MailBrand): MailRenderer {
  return (content, locale) => {
    const translator = getTranslator(locale);
    const { t } = translator;
    const template: Template<typeof content.kind> = templates[content.kind];
    return renderLayout({
      ...template(content, translator, brand),
      footer: [
        t('mail.footer.reason', { brand: brand.name }),
        t('mail.footer.product', { brand: brand.name, parent: brand.parentName }),
      ],
    });
  };
}
