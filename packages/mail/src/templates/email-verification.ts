import type { MailBrand } from './brand.ts';
import type { MailLayout } from './layout.ts';
import type { EmailVerificationMail } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/** The link that confirms the address of an account (see `createEmailVerificationMail`). */
export function emailVerificationLayout(
  content: EmailVerificationMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): Omit<MailLayout, 'footer'> {
  return {
    locale,
    brandName: brand.name,
    subject: t('mail.emailVerification.subject', { brand: brand.name }),
    preview: t('mail.emailVerification.preview', { brand: brand.name }),
    greeting: t('mail.emailVerification.greeting', { username: content.username }),
    paragraphs: [t('mail.emailVerification.body', { brand: brand.name })],
    action: { label: t('mail.emailVerification.action'), url: content.verifyUrl },
    closing: [
      t('mail.emailVerification.validity', { count: content.validForHours }),
      t('mail.emailVerification.ifNotYou'),
    ],
  };
}
