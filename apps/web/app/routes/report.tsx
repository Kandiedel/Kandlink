import { Button, SelectField, TextAreaField, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AuthPage } from '../components/AuthPage.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { clientAddressContext } from '../lib/client-address.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import {
  codeFromInput,
  isShortCode,
  isValidationError,
  shortLinkPrefix,
} from '../lib/links.server.ts';
import { logger } from '../lib/logger.server.ts';
import {
  clientSubject,
  enforceRateLimit,
  isWithinLimit,
  rateLimitRules,
} from '../lib/rate-limit.server.ts';
import {
  abuseReportCategories,
  abuseReportDescriptionMaxLength,
  checkAbuseReport,
  reportFormErrors,
} from '../lib/reports.server.ts';
import { requireAuthServices } from '../lib/session.server.ts';
import styles from './auth-form.module.css';

import type { Route } from './+types/report';

/** The hidden field that people never see and bots fill in. */
const honeypotField = 'website';

/**
 * Anyone can report a link here, signed in or not. `?code=` fills in the short link (the
 * error pages of the redirect service link here with it); `?sent` thanks for a report.
 */
export function loader({ request }: Route.LoaderArgs) {
  const query = new URL(request.url).searchParams;
  const code = query.get('code');
  return {
    sent: query.has('sent'),
    example: `${shortLinkPrefix()}abc1234`,
    // Only something that can be a code goes back into the page.
    link: code !== null && isShortCode(code) ? `${shortLinkPrefix()}${code}` : '',
    categories: abuseReportCategories,
    descriptionMaxLength: abuseReportDescriptionMaxLength,
  };
}

/**
 * Takes a report. Input errors come first and cost nothing; then the limit per address
 * (429 when used up). After that every report gets the same thanks, whether it was stored,
 * caught by the honeypot, over a quiet limit or about a code without a link: the form tells
 * nobody which codes exist or what happened to a report.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const input = {
    link: formValue(form, 'link') ?? '',
    category: formValue(form, 'category') ?? '',
    description: formValue(form, 'description') ?? '',
  };
  let report;
  try {
    report = checkAbuseReport({
      code: codeFromInput(input.link) ?? '',
      category: input.category,
      description: input.description,
    });
  } catch (error) {
    if (isValidationError(error)) {
      return data({ input, errors: reportFormErrors(error.fieldErrors) }, { status: 400 });
    }
    throw error;
  }

  const args = { request, context };
  const client = clientSubject(context);
  await enforceRateLimit(args, rateLimitRules.abuseReportAddress, client);
  const ip = context.get(clientAddressContext);
  const thanks = redirect('/report?sent', 303);
  if ((formValue(form, honeypotField) ?? '') !== '') {
    logger.info({ ip }, 'Abuse report dropped: the hidden field was filled in');
    return thanks;
  }
  // The second limit only counts reports that passed the first, so repeats do not use up
  // the budget of the link.
  const admitted =
    (await isWithinLimit(
      args,
      rateLimitRules.abuseReportAddressLink,
      `${client} ${report.code}`,
    )) && (await isWithinLimit(args, rateLimitRules.abuseReportLink, report.code));
  if (admitted) {
    const outcome = await services.reports.submit(report);
    logger.info(
      { ip, code: report.code, category: report.category, outcome },
      'Abuse report received',
    );
  }
  return thanks;
}

export default function Report({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  if (loaderData.sent) {
    return (
      <AuthPage title={t('report.sent.title')}>
        <p role="status">{t('report.sent.body')}</p>
        <Link to="/report" className={styles.aside}>
          {t('report.sent.another')}
        </Link>
      </AuthPage>
    );
  }
  const errors = actionData?.errors;
  const errorOf = (field: 'link' | 'category' | 'description') => {
    const message = errors?.[field];
    return message === undefined ? undefined : t(message);
  };
  return (
    <AuthPage title={t('report.title')}>
      <p>{t('report.body')}</p>
      {/* The server checks every field and answers in the visitor's language. */}
      <Form method="post" action="/report" className={styles.form} noValidate>
        <CsrfField />
        <TextField
          type="text"
          name="link"
          label={t('report.link')}
          hint={t('report.linkHint', { example: loaderData.example })}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          translate="no"
          required
          defaultValue={actionData?.input.link ?? loaderData.link}
          error={errorOf('link')}
        />
        <SelectField
          name="category"
          label={t('report.category')}
          required
          defaultValue={actionData?.input.category ?? ''}
          options={[
            { value: '', label: t('report.choose') },
            ...loaderData.categories.map((category) => ({
              value: category,
              label: t(`links.blockReasons.${category}`),
            })),
          ]}
          error={errorOf('category')}
        />
        <TextAreaField
          name="description"
          label={t('report.description')}
          hint={t('report.descriptionHint', { count: loaderData.descriptionMaxLength })}
          defaultValue={actionData?.input.description ?? ''}
          error={errorOf('description')}
        />
        {/* Hidden from people, screen readers and the keyboard; only bots fill it in. */}
        <div className="visually-hidden" aria-hidden="true">
          <label htmlFor="report-website">{t('report.honeypot')}</label>
          <input
            id="report-website"
            type="text"
            name={honeypotField}
            tabIndex={-1}
            autoComplete="off"
            defaultValue=""
          />
        </div>
        <Button type="submit" busy={busy} busyLabel={t('report.busy')}>
          {t('report.submit')}
        </Button>
      </Form>
    </AuthPage>
  );
}
