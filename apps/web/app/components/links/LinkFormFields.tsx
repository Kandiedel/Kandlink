import { AliasField, Button, TextField } from '@kandlink/ui';

import { useTranslator } from '../../lib/i18n.ts';
import { linkErrorMessages } from '../../lib/link-messages.ts';
import { CsrfField } from '../CsrfField.tsx';
import { ExpiryField } from './ExpiryField.tsx';
import styles from './LinkFormFields.module.css';

import type { LinkFormErrors } from '../../lib/link-messages.ts';
import type { LinkView } from '../../lib/link-view.ts';
import type { LinkStatus } from '@kandlink/core';

/** The states a user can choose; `expired` follows from the expiry. */
export const linkStatuses = ['active', 'disabled'] as const satisfies readonly LinkStatus[];

/** Set by the edit dialog on the dashboard: after saving, the user stays on the list. */
export const stayOnListField = 'stay';

/** What an action sends back with a form that has errors. */
interface FormResult<Values> {
  readonly errors: LinkFormErrors;
  readonly values: Values;
  readonly expiry: { readonly value: string };
}

export type CreateLinkResult = FormResult<{
  readonly targetUrl: string;
  readonly alias: string;
  readonly title: string;
}>;

export type EditLinkResult = FormResult<{
  readonly targetUrl: string;
  readonly title: string;
  readonly status: string;
}>;

/** Field limits of the link forms, as the loaders pass them. */
export interface LinkFieldLimits {
  readonly targetUrl: number;
  readonly title: number;
  readonly alias: number;
}

function useErrorMessage(errors: LinkFormErrors) {
  const { t } = useTranslator();
  return (field: string) => {
    const code = errors[field];
    return code === undefined ? undefined : t(linkErrorMessages[code]);
  };
}

export interface CreateLinkFieldsProps {
  /** The short link up to the code, shown in front of the alias field. */
  readonly aliasPrefix: string;
  readonly limits: LinkFieldLimits;
  readonly result: CreateLinkResult | undefined;
  /** The long URL to start with, e.g. handed over by the website's start page. */
  readonly initialTargetUrl?: string | undefined;
  readonly busy: boolean;
}

/**
 * The fields of the form that shortens a link: the long URL, and alias, title and expiry
 * behind a disclosure. Used by the page `/links/new` and by the dialog on the dashboard, so
 * both send the same form to the same action.
 */
export function CreateLinkFields({
  aliasPrefix,
  limits,
  result,
  initialTargetUrl,
  busy,
}: CreateLinkFieldsProps) {
  const { t } = useTranslator();
  const message = useErrorMessage(result?.errors ?? {});
  // The optional fields stay open when they hold a value or an error.
  const optionsOpen =
    result !== undefined &&
    (result.values.alias !== '' ||
      result.values.title !== '' ||
      result.expiry.value !== '' ||
      ['alias', 'title', 'expiresAt'].some((field) => message(field) !== undefined));
  return (
    <>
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
        maxLength={limits.targetUrl}
        required
        defaultValue={result?.values.targetUrl ?? initialTargetUrl}
        error={message('targetUrl')}
      />
      <details className={styles.options} open={optionsOpen || undefined}>
        <summary className={styles.summary}>{t('links.create.moreOptions')}</summary>
        <div className={styles.optionFields}>
          <AliasField
            name="alias"
            prefix={aliasPrefix}
            label={t('links.fields.alias')}
            hint={t('links.fields.aliasHint')}
            maxLength={limits.alias}
            defaultValue={result?.values.alias}
            error={message('alias')}
          />
          <TextField
            type="text"
            name="title"
            label={t('links.fields.title')}
            hint={t('links.fields.titleHint', { count: limits.title })}
            autoComplete="off"
            defaultValue={result?.values.title}
            error={message('title')}
          />
          <ExpiryField submitted={result?.expiry.value} error={message('expiresAt')} />
        </div>
      </details>
      <Button type="submit" busy={busy} busyLabel={t('links.create.busy')}>
        {t('links.create.submit')}
      </Button>
    </>
  );
}

export interface EditLinkFieldsProps {
  readonly link: Pick<LinkView, 'targetUrl' | 'title' | 'expiresAt'>;
  /** The stored status of the link. */
  readonly status: LinkStatus;
  readonly limits: Omit<LinkFieldLimits, 'alias'>;
  readonly result: EditLinkResult | undefined;
  readonly busy: boolean;
}

/**
 * The fields of the form that changes a link: target, title, state and expiry. Used by the
 * page `/links/:id/edit` and by the dialog on the dashboard.
 */
export function EditLinkFields({ link, status, limits, result, busy }: EditLinkFieldsProps) {
  const { t } = useTranslator();
  const message = useErrorMessage(result?.errors ?? {});
  const chosen = result === undefined ? status : result.values.status;
  const statusError = message('status');
  return (
    <>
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
        maxLength={limits.targetUrl}
        required
        defaultValue={result?.values.targetUrl ?? link.targetUrl}
        error={message('targetUrl')}
      />
      <TextField
        type="text"
        name="title"
        label={t('links.fields.title')}
        hint={t('links.fields.titleHint', { count: limits.title })}
        autoComplete="off"
        defaultValue={result?.values.title ?? link.title ?? ''}
        error={message('title')}
      />
      <fieldset
        className={styles.choices}
        aria-describedby={statusError === undefined ? undefined : 'status-error'}
      >
        <legend className={styles.legend}>{t('links.fields.state')}</legend>
        {linkStatuses.map((value) => (
          <label key={value} className={styles.choice}>
            <input type="radio" name="status" value={value} defaultChecked={chosen === value} />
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
        submitted={result?.expiry.value}
        error={message('expiresAt')}
      />
      <Button type="submit" busy={busy} busyLabel={t('links.edit.busy')}>
        {t('links.edit.submit')}
      </Button>
    </>
  );
}
