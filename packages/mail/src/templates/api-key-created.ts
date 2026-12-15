import type { MailBrand } from './brand.ts';
import type { EmailChangeLayout } from './email-change.ts';
import type { ApiKeyCreatedMail } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/** Tells the owner that a new API key exists, so a key nobody wanted gets revoked in time. */
export function apiKeyCreatedLayout(
  content: ApiKeyCreatedMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): EmailChangeLayout {
  return {
    locale,
    brandName: brand.name,
    subject: t('mail.apiKeyCreated.subject', { brand: brand.name }),
    preview: t('mail.apiKeyCreated.preview'),
    greeting: t('mail.apiKeyCreated.greeting', { username: content.username }),
    paragraphs: [
      t('mail.apiKeyCreated.body', { brand: brand.name }),
      t('mail.apiKeyCreated.ifYou'),
      t('mail.apiKeyCreated.ifNotYou'),
    ],
    action: { label: t('mail.apiKeyCreated.action'), url: content.manageUrl },
  };
}
