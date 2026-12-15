import type { MailBrand } from './brand.ts';
import type { EmailChangeLayout } from './email-change.ts';
import type { AccountDeletedMail } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/**
 * Confirms a deletion to the address the account had. Sent after the account is gone, so
 * it names no account: there is nothing left to name.
 */
export function accountDeletedLayout(
  content: AccountDeletedMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): EmailChangeLayout {
  return {
    locale,
    brandName: brand.name,
    reason: 'previousAddress',
    subject: t('mail.accountDeleted.subject', { brand: brand.name }),
    preview: t('mail.accountDeleted.preview'),
    greeting: t('mail.accountDeleted.greeting'),
    paragraphs: [
      t('mail.accountDeleted.body', { brand: brand.name }),
      t('mail.accountDeleted.ifYou'),
      t('mail.accountDeleted.ifNotYou'),
    ],
    action: { label: t('mail.accountDeleted.action'), url: content.signUpUrl },
  };
}
