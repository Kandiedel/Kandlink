import type { MailBrand } from './brand.ts';
import type { EmailChangeLayout } from './email-change.ts';
import type { LinkBlockedMail, LinkUnblockedMail } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/** Tells the owner that an admin blocked one of their links, why, and what is left to do. */
export function linkBlockedLayout(
  content: LinkBlockedMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): EmailChangeLayout {
  const shortLink = content.shortLink;
  return {
    locale,
    brandName: brand.name,
    subject: t('mail.linkBlocked.subject', { shortLink }),
    preview: t('mail.linkBlocked.preview'),
    greeting: t('mail.linkBlocked.greeting', { username: content.username }),
    paragraphs: [
      t('mail.linkBlocked.body', { shortLink }),
      t('mail.linkBlocked.reason', { reason: t(`links.blockReasons.${content.reason}`) }),
      t('mail.linkBlocked.next'),
    ],
    action: { label: t('mail.linkBlocked.action'), url: content.linkUrl },
  };
}

/** Tells the owner that the block of one of their links was lifted. */
export function linkUnblockedLayout(
  content: LinkUnblockedMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): EmailChangeLayout {
  const shortLink = content.shortLink;
  return {
    locale,
    brandName: brand.name,
    subject: t('mail.linkUnblocked.subject', { shortLink }),
    preview: t('mail.linkUnblocked.preview'),
    greeting: t('mail.linkUnblocked.greeting', { username: content.username }),
    paragraphs: [t('mail.linkUnblocked.body', { shortLink })],
    action: { label: t('mail.linkUnblocked.action'), url: content.linkUrl },
  };
}
