import { Button, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { ExpiryField } from '../components/links/ExpiryField.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { linkErrorMessages } from '../lib/link-messages.ts';
import {
  firstLinkErrors,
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

const statuses = ['active', 'disabled'] as const satisfies readonly LinkStatus[];

function isLinkStatus(value: string | undefined): value is LinkStatus {
  return statuses.some((status) => status === value);
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  try {
    const link = await services.links.get(user, params.id);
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
 * other users and unknown IDs both end on the not-found page.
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
      return redirect(`/links/${link.id}?saved=1`, { status: 303 });
    } catch (error) {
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

export default function EditLink({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const { link } = loaderData;
  const errors: LinkFormErrors = actionData?.errors ?? {};
  const message = (field: string) => {
    const code = errors[field];
    return code === undefined ? undefined : t(linkErrorMessages[code]);
  };
  const status = actionData === undefined ? loaderData.status : actionData.values.status;
  const statusError = message('status');
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={t('links.edit.title', { code: link.code })}
    >
      <div className={styles.page}>
        <Link to={`/links/${link.id}`} className={styles.navLink}>
          {t('links.edit.cancel')}
        </Link>
        <h1 className={styles.title}>
          {t('links.edit.heading')} <span className={styles.code}>{link.shortText}</span>
        </h1>
        <p className={styles.body}>{t('links.edit.body')}</p>
        {/* The server checks every field and answers in the visitor's language. */}
        <Form method="post" className={styles.form} noValidate>
          <CsrfField />
          <TextField
            type="url"
            name="targetUrl"
            label={t('links.fields.targetUrl')}
            hint={t('links.fields.targetUrlHint')}
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={loaderData.limits.targetUrl}
            required
            defaultValue={actionData?.values.targetUrl ?? link.targetUrl}
            error={message('targetUrl')}
          />
          <TextField
            type="text"
            name="title"
            label={t('links.fields.title')}
            hint={t('links.fields.titleHint', { count: loaderData.limits.title })}
            autoComplete="off"
            defaultValue={actionData?.values.title ?? link.title ?? ''}
            error={message('title')}
          />
          <fieldset
            className={styles.choices}
            aria-describedby={statusError === undefined ? undefined : 'status-error'}
          >
            <legend className={styles.legend}>{t('links.fields.state')}</legend>
            {statuses.map((value) => (
              <label key={value} className={styles.choice}>
                <input type="radio" name="status" value={value} defaultChecked={status === value} />
                {t(value === 'active' ? 'links.fields.stateActive' : 'links.fields.stateDisabled')}
              </label>
            ))}
            {statusError === undefined ? null : (
              <p id="status-error" className={styles.choiceError}>
                {statusError}
              </p>
            )}
          </fieldset>
          <ExpiryField
            current={link.expiresAt}
            submitted={actionData?.expiry.value}
            error={message('expiresAt')}
          />
          <Button type="submit" busy={busy} busyLabel={t('links.edit.busy')}>
            {t('links.edit.submit')}
          </Button>
        </Form>
      </div>
    </AppShell>
  );
}
