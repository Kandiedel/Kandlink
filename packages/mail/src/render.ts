import { getTranslator } from '@kandlink/i18n';

import { abuseReportLayout } from './templates/abuse-report.ts';
import { accountDeletedLayout } from './templates/account-deleted.ts';
import { accountExistsLayout } from './templates/account-exists.ts';
import { apiKeyCreatedLayout } from './templates/api-key-created.ts';
import {
  emailChangedLayout,
  emailChangeNewLayout,
  emailChangeOldLayout,
  emailChangeTakenLayout,
} from './templates/email-change.ts';
import { emailVerificationLayout } from './templates/email-verification.ts';
import { renderLayout } from './templates/layout.ts';
import { linkBlockedLayout, linkUnblockedLayout } from './templates/link-moderation.ts';
import { passwordChangedLayout } from './templates/password-changed.ts';
import { passwordResetLayout } from './templates/password-reset.ts';

import type { MailBrand } from './templates/brand.ts';
import type { EmailChangeLayout } from './templates/email-change.ts';
import type { MailContent, MailRenderer } from '@kandlink/core';
import type { AppTranslator } from '@kandlink/i18n';

/** Picks the template of a mail kind; the switch is exhaustive, so a new kind needs one. */
function layoutOf(
  content: MailContent,
  translator: AppTranslator,
  brand: MailBrand,
): EmailChangeLayout {
  switch (content.kind) {
    case 'account_exists':
      return accountExistsLayout(content, translator, brand);
    case 'email_verification':
      return emailVerificationLayout(content, translator, brand);
    case 'password_reset':
      return passwordResetLayout(content, translator, brand);
    case 'password_changed':
      return passwordChangedLayout(content, translator, brand);
    case 'email_change_old':
      return emailChangeOldLayout(content, translator, brand);
    case 'email_change_new':
      return emailChangeNewLayout(content, translator, brand);
    case 'email_change_taken':
      return emailChangeTakenLayout(content, translator, brand);
    case 'email_changed':
      return emailChangedLayout(content, translator, brand);
    case 'api_key_created':
      return apiKeyCreatedLayout(content, translator, brand);
    case 'account_deleted':
      return accountDeletedLayout(content, translator, brand);
    case 'link_blocked':
      return linkBlockedLayout(content, translator, brand);
    case 'link_unblocked':
      return linkUnblockedLayout(content, translator, brand);
    case 'abuse_report':
      return abuseReportLayout(content, translator, brand);
  }
}

const reasonMessages = {
  account: 'mail.footer.reason',
  newAddress: 'mail.footer.reasonNewAddress',
  previousAddress: 'mail.footer.reasonPreviousAddress',
  operators: 'mail.footer.reasonOperators',
} as const;

/** Renders every kind of account mail in the requested language. */
export function createMailRenderer(brand: MailBrand): MailRenderer {
  return (content, locale) => {
    const translator = getTranslator(locale);
    const { t } = translator;
    const { reason, ...layout } = layoutOf(content, translator, brand);
    return renderLayout({
      ...layout,
      footer: [
        t(reasonMessages[reason ?? 'account'], { brand: brand.name }),
        t('mail.footer.product', { brand: brand.name, parent: brand.parentName }),
      ],
    });
  };
}
