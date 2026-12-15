import type { MailBrand } from './brand.ts';
import type { MailLayout } from './layout.ts';
import type {
  EmailChangedMail,
  EmailChangeNewMail,
  EmailChangeOldMail,
  EmailChangeTakenMail,
} from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/** Why the recipient gets a mail, when it is not "an account uses this address". */
export type FooterReason = 'newAddress' | 'previousAddress' | 'operators';

export type EmailChangeLayout = Omit<MailLayout, 'footer'> & { readonly reason?: FooterReason };

/** Asks the current address to agree to the change (see `createEmailChangeService`). */
export function emailChangeOldLayout(
  content: EmailChangeOldMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): EmailChangeLayout {
  return {
    locale,
    brandName: brand.name,
    subject: t('mail.emailChangeOld.subject', { brand: brand.name }),
    preview: t('mail.emailChangeOld.preview', { newEmail: content.newEmail }),
    greeting: t('mail.emailChangeOld.greeting', { username: content.username }),
    paragraphs: [t('mail.emailChangeOld.body', { brand: brand.name, newEmail: content.newEmail })],
    action: { label: t('mail.emailChangeOld.action'), url: content.confirmUrl },
    closing: [
      t('mail.emailChangeOld.validity', { count: content.validForHours }),
      t('mail.emailChangeOld.ifNotYou'),
    ],
  };
}

/** Asks the new address to prove that it receives mail, which completes the change. */
export function emailChangeNewLayout(
  content: EmailChangeNewMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): EmailChangeLayout {
  return {
    locale,
    brandName: brand.name,
    reason: 'newAddress',
    subject: t('mail.emailChangeNew.subject', { brand: brand.name }),
    preview: t('mail.emailChangeNew.preview', { brand: brand.name }),
    greeting: t('mail.emailChangeNew.greeting', { username: content.username }),
    paragraphs: [t('mail.emailChangeNew.body', { brand: brand.name })],
    action: { label: t('mail.emailChangeNew.action'), url: content.confirmUrl },
    closing: [
      t('mail.emailChangeNew.validity', { count: content.validForHours }),
      t('mail.emailChangeNew.ifNotYou'),
    ],
  };
}

/** Tells the owner of a taken address that someone tried to move an account to it. */
export function emailChangeTakenLayout(
  content: EmailChangeTakenMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): EmailChangeLayout {
  return {
    locale,
    brandName: brand.name,
    subject: t('mail.emailChangeTaken.subject', { brand: brand.name }),
    preview: t('mail.emailChangeTaken.preview'),
    greeting: t('mail.emailChangeTaken.greeting'),
    paragraphs: [
      t('mail.emailChangeTaken.body', { brand: brand.name }),
      t('mail.emailChangeTaken.ifYou'),
    ],
    action: { label: t('mail.emailChangeTaken.action'), url: content.signInUrl },
  };
}

/** Tells the previous address that the account moved away from it. */
export function emailChangedLayout(
  content: EmailChangedMail,
  { t, locale }: AppTranslator,
  brand: MailBrand,
): EmailChangeLayout {
  return {
    locale,
    brandName: brand.name,
    reason: 'previousAddress',
    subject: t('mail.emailChanged.subject', { brand: brand.name }),
    preview: t('mail.emailChanged.preview', { newEmail: content.newEmail }),
    greeting: t('mail.emailChanged.greeting', { username: content.username }),
    paragraphs: [
      t('mail.emailChanged.body', { brand: brand.name, newEmail: content.newEmail }),
      t('mail.emailChanged.ifYou'),
      t('mail.emailChanged.ifNotYou'),
    ],
    action: { label: t('mail.emailChanged.action'), url: content.signInUrl },
  };
}
