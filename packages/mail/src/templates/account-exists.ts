import type { MailBrand } from './brand.ts';
import type { MailLayout } from './layout.ts';
import type { AccountExistsMail } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/** Answers a sign-up with an address that already has an account (see `AccountService`). */
export function accountExistsLayout(
  content: AccountExistsMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): Omit<MailLayout, 'footer'> {
  return {
    locale,
    brandName: brand.name,
    subject: t('mail.accountExists.subject', { brand: brand.name }),
    preview: t('mail.accountExists.preview'),
    greeting: t('mail.accountExists.greeting', { username: content.username }),
    paragraphs: [
      t('mail.accountExists.body', { brand: brand.name }),
      t('mail.accountExists.ifYou'),
    ],
    action: { label: t('mail.accountExists.action'), url: content.signInUrl },
    closing: [t('mail.accountExists.ifNotYou')],
  };
}
