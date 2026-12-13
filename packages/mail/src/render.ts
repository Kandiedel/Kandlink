import { getTranslator } from '@kandlink/i18n';

import { accountExistsLayout } from './templates/account-exists.ts';
import { emailVerificationLayout } from './templates/email-verification.ts';
import { renderLayout } from './templates/layout.ts';
import { passwordChangedLayout } from './templates/password-changed.ts';
import { passwordResetLayout } from './templates/password-reset.ts';

import type { MailBrand } from './templates/brand.ts';
import type { MailLayout } from './templates/layout.ts';
import type { MailContent, MailRenderer } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/** Picks the template of a mail kind; the switch is exhaustive, so a new kind needs one. */
function layoutOf(
  content: MailContent,
  translator: AppTranslator,
  brand: MailBrand,
): Omit<MailLayout, 'footer'> {
  switch (content.kind) {
    case 'account_exists':
      return accountExistsLayout(content, translator, brand);
    case 'email_verification':
      return emailVerificationLayout(content, translator, brand);
    case 'password_reset':
      return passwordResetLayout(content, translator, brand);
    case 'password_changed':
      return passwordChangedLayout(content, translator, brand);
  }
}

/** Renders every kind of account mail in the requested language. */
export function createMailRenderer(brand: MailBrand): MailRenderer {
  return (content, locale) => {
    const translator = getTranslator(locale);
    const { t } = translator;
    return renderLayout({
      ...layoutOf(content, translator, brand),
      footer: [
        t('mail.footer.reason', { brand: brand.name }),
        t('mail.footer.product', { brand: brand.name, parent: brand.parentName }),
      ],
    });
  };
}
