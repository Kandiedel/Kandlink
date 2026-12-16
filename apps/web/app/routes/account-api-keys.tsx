import { resolvePreferences } from '@kandlink/i18n';
import { Button, cx, TextField, useToast } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { LocalDateTime } from '../components/links/LocalDateTime.tsx';
import {
  defaultMaxActiveApiKeys,
  isDomainError,
  isValidationError,
} from '../lib/accounts.server.ts';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useHydrated } from '../lib/hydrated.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { enforceRateLimit, rateLimitRules } from '../lib/rate-limit.server.ts';
import { requestError } from '../lib/request-error.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './account.module.css';
import formStyles from './links.module.css';

import type { Route } from './+types/account-api-keys';
import type { ApiKeyAccess, FieldErrors } from '@kandlink/core';

/** What the page says after revoking, from the address it redirects to. */
const notices = ['revoked', 'missing'] as const;
type Notice = (typeof notices)[number];

function isNotice(value: string | null): value is Notice {
  return notices.some((notice) => notice === value);
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const keys = await services.apiKeys.list(user);
  const notice = new URL(request.url).searchParams.get('done');
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    verified: user.emailVerifiedAt !== null,
    maxKeys: defaultMaxActiveApiKeys,
    notice: isNotice(notice) ? notice : null,
    keys: keys.map((key) => ({
      id: key.id,
      name: key.name,
      prefix: key.prefix,
      access: key.scopes.includes('write') ? ('readWrite' as const) : ('read' as const),
      createdAt: key.createdAt.toISOString(),
      lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    })),
  };
}

interface CreateErrors {
  readonly name?: 'required' | 'tooLong';
  readonly limitReached?: true;
}

/**
 * Creates a key and shows it in the answer to this request, once: it never goes into an
 * address, a redirect or storage. Revoking redirects back, so a reload repeats nothing.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const intent = formValue(form, 'intent');

  if (intent === 'revoke') {
    let revoked = true;
    try {
      const id = formValue(form, 'key') ?? '';
      await services.apiKeys.revoke(user, id);
      logger.info({ userId: user.id, apiKeyId: id }, 'API key revoked');
    } catch (error) {
      if (!isDomainError(error) || error.code !== 'not_found') {
        throw error;
      }
      revoked = false;
    }
    return redirect(`/account/api-keys?done=${revoked ? 'revoked' : 'missing'}`, 303);
  }
  if (intent !== 'create') {
    throw requestError(request, 400);
  }

  const name = formValue(form, 'name') ?? '';
  const access: ApiKeyAccess = formValue(form, 'access') === 'readWrite' ? 'readWrite' : 'read';
  if (name.trim() === '') {
    return data(
      { errors: { name: 'required' } satisfies CreateErrors, created: null, name, access },
      { status: 400 },
    );
  }
  await enforceRateLimit({ request, context }, rateLimitRules.apiKeyCreateAccount, user.id);
  try {
    const { key, token } = await services.apiKeys.create(user, {
      name,
      access,
      locale: resolvePreferences(request.headers).locale,
    });
    logger.info({ userId: user.id, apiKeyId: key.id }, 'API key created');
    return data(
      {
        errors: {} satisfies CreateErrors,
        created: { name: key.name, token },
        name: '',
        access: 'read' as const,
      },
      // Never kept by a browser or proxy cache: the page holds the key.
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (isDomainError(error) && error.code === 'forbidden') {
      throw requestError(request, 403);
    }
    if (!isValidationError(error)) {
      throw error;
    }
    return data(
      { errors: createErrors(error.fieldErrors), created: null, name, access },
      { status: 400 },
    );
  }
}

function createErrors(fieldErrors: FieldErrors): CreateErrors {
  if (fieldErrors.keys !== undefined) {
    return { limitReached: true };
  }
  return {
    name: fieldErrors.name?.includes('apiKey.nameTooLong') === true ? 'tooLong' : 'required',
  };
}

const noticeMessages = {
  revoked: 'account.apiKeys.revoked',
  missing: 'account.apiKeys.missing',
} as const satisfies Record<Notice, string>;

const accessMessages = {
  read: 'account.apiKeys.read',
  readWrite: 'account.apiKeys.readWrite',
} as const satisfies Record<ApiKeyAccess, string>;

export default function AccountApiKeys({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const { keys, notice, verified, maxKeys } = loaderData;
  const errors: CreateErrors = actionData?.errors ?? {};
  const created = actionData?.created ?? null;
  const chosenAccess = actionData?.access ?? 'read';
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="apiKeys"
      pageTitle={t('account.apiKeys.title')}
    >
      <div className={formStyles.page}>
        <Link to="/account" className={cx(formStyles.navLink, 'text-action')}>
          {t('account.back')}
        </Link>
        <h1 className={formStyles.title}>{t('account.apiKeys.title')}</h1>
        <p className={formStyles.body}>{t('account.apiKeys.body')}</p>
        {notice === null || actionData !== undefined ? null : (
          <p role="status" className={formStyles.status}>
            {t(noticeMessages[notice])}
          </p>
        )}
        {created === null ? null : <NewKey name={created.name} token={created.token} />}

        <section className={styles.section} aria-labelledby="keys-title">
          <h2 id="keys-title" className={styles.sectionTitle}>
            {t('account.apiKeys.listTitle')}
          </h2>
          {keys.length === 0 ? (
            <p className={styles.body}>{t('account.apiKeys.none')}</p>
          ) : (
            <ul className={styles.sessions}>
              {keys.map((key) => (
                <li key={key.id} className={styles.session}>
                  <div className={styles.sessionHead}>
                    <p className={styles.device}>{key.name}</p>
                    <p className={cx(styles.mono, styles.keyPrefix)} translate="no">
                      {key.prefix}
                    </p>
                  </div>
                  <dl className={styles.sessionFacts}>
                    <div>
                      <dt>{t('account.apiKeys.access')}</dt>
                      <dd>{t(accessMessages[key.access])}</dd>
                    </div>
                    <div>
                      <dt>{t('account.apiKeys.created')}</dt>
                      <dd>
                        <LocalDateTime value={key.createdAt} />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('account.apiKeys.lastUsed')}</dt>
                      <dd>
                        {key.lastUsedAt === null ? (
                          t('account.apiKeys.neverUsed')
                        ) : (
                          <LocalDateTime value={key.lastUsedAt} />
                        )}
                      </dd>
                    </div>
                  </dl>
                  <Form method="post" className={styles.sessionAction}>
                    <CsrfField />
                    <input type="hidden" name="intent" value="revoke" />
                    <input type="hidden" name="key" value={key.id} />
                    <Button
                      type="submit"
                      variant="secondary"
                      aria-label={t('account.apiKeys.revokeLabel', { name: key.name })}
                    >
                      {t('account.apiKeys.revoke')}
                    </Button>
                  </Form>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.section} aria-labelledby="create-title">
          <h2 id="create-title" className={styles.sectionTitle}>
            {t('account.apiKeys.createTitle')}
          </h2>
          {verified ? (
            <Form method="post" className={formStyles.form} noValidate>
              <CsrfField />
              <input type="hidden" name="intent" value="create" />
              {errors.limitReached === true ? (
                <p role="alert" className={styles.alert}>
                  {t('account.apiKeys.errors.limitReached', { count: maxKeys })}
                </p>
              ) : (
                <p className={styles.body}>{t('account.apiKeys.limit', { count: maxKeys })}</p>
              )}
              <TextField
                type="text"
                name="name"
                label={t('account.apiKeys.name')}
                hint={t('account.apiKeys.nameHint')}
                autoComplete="off"
                maxLength={100}
                required
                defaultValue={actionData?.name ?? ''}
                error={
                  errors.name === undefined
                    ? undefined
                    : t(
                        errors.name === 'required'
                          ? 'account.apiKeys.errors.nameRequired'
                          : 'account.apiKeys.errors.nameTooLong',
                      )
                }
              />
              <fieldset className={styles.choices}>
                <legend className={styles.legend}>{t('account.apiKeys.access')}</legend>
                {(['read', 'readWrite'] as const).map((value) => (
                  <label key={value} className={styles.choice}>
                    <input
                      type="radio"
                      name="access"
                      value={value}
                      defaultChecked={chosenAccess === value}
                    />
                    {t(accessMessages[value])}
                    <span className={styles.choiceHint}>
                      {t(
                        value === 'read'
                          ? 'account.apiKeys.readHint'
                          : 'account.apiKeys.readWriteHint',
                      )}
                    </span>
                  </label>
                ))}
              </fieldset>
              <Button type="submit" busy={busy} busyLabel={t('account.apiKeys.busy')}>
                {t('account.apiKeys.submit')}
              </Button>
            </Form>
          ) : (
            <p className={styles.body}>{t('account.apiKeys.unverified')}</p>
          )}
        </section>
      </div>
    </AppShell>
  );
}

/** The key that was just created: shown once, selectable, and copyable with JavaScript. */
function NewKey({ name, token }: { readonly name: string; readonly token: string }) {
  const { t } = useTranslator();
  const hydrated = useHydrated();
  const toast = useToast();
  return (
    <section className={styles.newKey} aria-labelledby="new-key-title">
      <h2 id="new-key-title" className={styles.sectionTitle}>
        {t('account.apiKeys.newTitle')}
      </h2>
      <p className={styles.body}>{t('account.apiKeys.newBody')}</p>
      <TextField
        type="text"
        name="createdKey"
        label={`${t('account.apiKeys.keyLabel')}: ${name}`}
        value={token}
        readOnly
        autoComplete="off"
        spellCheck={false}
        className={styles.mono}
        onFocus={(event) => {
          event.currentTarget.select();
        }}
      />
      {hydrated ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            navigator.clipboard.writeText(token).then(
              () => {
                toast.show(t('account.apiKeys.copied'));
              },
              () => {
                toast.show(t('account.apiKeys.copyFailed'), { tone: 'error' });
              },
            );
          }}
        >
          {t('account.apiKeys.copy')}
        </Button>
      ) : null}
    </section>
  );
}
