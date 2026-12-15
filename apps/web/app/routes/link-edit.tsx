import { cx } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import {
  EditLinkFields,
  linkStatuses,
  stayOnListField,
} from '../components/links/LinkFormFields.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import {
  firstLinkErrors,
  isLinkBlockedError,
  isValidationError,
  linkErrorResponse,
  linkTitleMaxLength,
  readExpiry,
  targetUrlMaxLength,
  toLinkView,
} from '../lib/links.server.ts';
import { logger } from '../lib/logger.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './links.module.css';

import type { LinkFormErrors } from '../lib/link-messages.ts';
import type { Route } from './+types/link-edit';
import type { LinkStatus } from '@kandlink/core';

function isLinkStatus(value: string | undefined): value is LinkStatus {
  return linkStatuses.some((status) => status === value);
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  try {
    const link = await services.links.get(user, params.id);
    if (link.blockedAt !== null || link.targetBlocked) {
      // Nothing to edit; the link's page says why.
      throw redirect(`/links/${link.id}`);
    }
    return {
      brandName: siteConfig.brand.name,
      username: user.username,
      link: toLinkView(link),
      status: link.status,
      limits: { targetUrl: targetUrlMaxLength, title: linkTitleMaxLength },
    };
  } catch (error) {
    throw linkErrorResponse(request, error);
  }
}

/**
 * Saves the target, title, state and expiry of a link. The code never changes. Links of
 * other users and unknown IDs both end on the not-found page. A save from this page continues
 * on the link's page; a save from the dashboard dialog answers `{ saved: true }`, so the dialog
 * closes and the list, which reloads after the action, shows the change.
 */
export async function action({ request, context, params }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const status = formValue(form, 'status');
  const values = {
    targetUrl: formValue(form, 'targetUrl') ?? '',
    title: formValue(form, 'title') ?? '',
    status: status ?? '',
  };
  const expiry = readExpiry(form);

  const errors: LinkFormErrors = {};
  if (!expiry.ok) {
    errors.expiresAt = 'expiresAt.invalid';
  }
  if (!isLinkStatus(status)) {
    errors.status = 'status.invalid';
  }
  if (expiry.ok && isLinkStatus(status)) {
    try {
      const link = await services.links.update(user, params.id, {
        targetUrl: values.targetUrl,
        title: values.title,
        status,
        expiresAt: expiry.expiresAt,
      });
      logger.info({ userId: user.id, linkId: link.id }, 'Link changed');
      if (formValue(form, stayOnListField) === '1') {
        return { saved: true as const };
      }
      return redirect(`/links/${link.id}?saved=1`, { status: 303 });
    } catch (error) {
      if (isLinkBlockedError(error)) {
        return redirect(`/links/${params.id}`, { status: 303 });
      }
      if (!isValidationError(error)) {
        throw linkErrorResponse(request, error);
      }
      Object.assign(errors, firstLinkErrors(error.fieldErrors));
    }
  } else {
    // The link must exist before its form errors are shown.
    try {
      await services.links.get(user, params.id);
    } catch (error) {
      throw linkErrorResponse(request, error);
    }
  }
  return data({ errors, values, expiry: expiry.submitted }, { status: 400 });
}

/**
 * The page to change a link. The dashboard opens the same form in a dialog; this page is its
 * fallback without JavaScript and the target of direct links.
 */
export default function EditLink({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const { link } = loaderData;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={t('links.edit.title', { code: link.code })}
    >
      <div className={styles.page}>
        <Link to={`/links/${link.id}`} className={cx(styles.navLink, 'text-action')}>
          {t('links.edit.cancel')}
        </Link>
        <h1 className={styles.title}>
          {t('links.edit.heading')} <span className={styles.code}>{link.shortText}</span>
        </h1>
        <p className={styles.body}>{t('links.edit.body')}</p>
        {/* The server checks every field and answers in the visitor's language. */}
        <Form method="post" className={styles.form} noValidate>
          <EditLinkFields
            link={link}
            status={loaderData.status}
            limits={loaderData.limits}
            result={actionData !== undefined && 'errors' in actionData ? actionData : undefined}
            busy={busy}
          />
        </Form>
      </div>
    </AppShell>
  );
}
