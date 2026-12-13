import type { MailBrand } from './brand.ts';
import type { MailLayout } from './layout.ts';
import type { PasswordResetMail } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/** The link that sets a new password (see `createPasswordResetMail`). */
export function passwordResetLayout(
  content: PasswordResetMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): Omit<MailLayout, 'footer'> {
  return {
    locale,
    brandName: brand.name,
    subject: t('mail.passwordReset.subject', { brand: brand.name }),
    preview: t('mail.passwordReset.preview', { brand: brand.name }),
    greeting: t('mail.passwordReset.greeting', { username: content.username }),
    paragraphs: [t('mail.passwordReset.body', { brand: brand.name })],
    action: { label: t('mail.passwordReset.action'), url: content.resetUrl },
    closing: [
      t('mail.passwordReset.validity', { count: content.validForMinutes }),
      t('mail.passwordReset.ifNotYou'),
    ],
  };
}
