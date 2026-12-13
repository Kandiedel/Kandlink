import type { MailBrand } from './brand.ts';
import type { MailLayout } from './layout.ts';
import type { PasswordChangedMail } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/** Tells the owner that a reset link changed the password (see `PasswordResetService`). */
export function passwordChangedLayout(
  content: PasswordChangedMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): Omit<MailLayout, 'footer'> {
  return {
    locale,
    brandName: brand.name,
    subject: t('mail.passwordChanged.subject', { brand: brand.name }),
    preview: t('mail.passwordChanged.preview'),
    greeting: t('mail.passwordChanged.greeting', { username: content.username }),
    paragraphs: [
      t('mail.passwordChanged.body', { brand: brand.name }),
      t('mail.passwordChanged.ifYou'),
      t('mail.passwordChanged.ifNotYou'),
    ],
    action: { label: t('mail.passwordChanged.action'), url: content.resetUrl },
  };
}
