import type { MailBrand } from './brand.ts';
import type { EmailChangeLayout } from './email-change.ts';
import type { AbuseReportMail } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/**
 * Tells the operators that someone reported a link. Only the link and the category: what
 * the reporter wrote stays in the admin area.
 */
export function abuseReportLayout(
  content: AbuseReportMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): EmailChangeLayout {
  const shortLink = content.shortLink;
  return {
    locale,
    brandName: brand.name,
    subject: t('mail.abuseReport.subject', { shortLink }),
    preview: t('mail.abuseReport.preview'),
    greeting: t('mail.abuseReport.greeting'),
    paragraphs: [
      t('mail.abuseReport.body', { shortLink }),
      t('mail.abuseReport.category', { category: t(`links.blockReasons.${content.category}`) }),
      t('mail.abuseReport.next'),
    ],
    action: { label: t('mail.abuseReport.action'), url: content.reportsUrl },
    reason: 'operators',
  };
}
