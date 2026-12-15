import { Badge, Button, cx, SelectField, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { LocalDateTime } from '../components/links/LocalDateTime.tsx';
import {
  isDomainError,
  isLinkBlockReason,
  linkBlockReasons,
  moderationConflictOf,
  moderationConflicts,
  moderationNoteMaxLength,
  requireAdmin,
} from '../lib/admin.server.ts';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { domainsHref } from '../lib/domain-list.ts';
import { hostnameOf } from '../lib/domains.server.ts';
import {
  codeFromInput,
  isValidationError,
  shortLinkPrefix,
  toLinkView,
} from '../lib/links.server.ts';
import { logger } from '../lib/logger.server.ts';
import { requestError } from '../lib/request-error.server.ts';
import { requireAuthServices } from '../lib/session.server.ts';
import styles from './admin.module.css';
import formStyles from './links.module.css';

import type { Route } from './+types/admin';

type FindError = 'required' | 'notFound';
type ActionError = 'reason' | 'noteTooLong' | 'alreadyBlocked' | 'notBlocked';

const actionErrorMessages = {
  reason: 'admin.errors.reason',
  noteTooLong: 'admin.errors.noteTooLong',
  alreadyBlocked: 'admin.errors.alreadyBlocked',
  notBlocked: 'admin.errors.notBlocked',
} as const satisfies Record<ActionError, string>;

export async function loader({ request, context }: Route.LoaderArgs) {
  const admin = requireAdmin(request, context);
  const services = requireAuthServices(request, context);
  const query = new URL(request.url).searchParams;
  const input = query.get('code');
  const done = query.get('done');
  const base = {
    brandName: siteConfig.brand.name,
    username: admin.username,
    example: `${shortLinkPrefix()}abc1234`,
    input: input ?? '',
    done: done === 'blocked' || done === 'unblocked' ? done : null,
    noteMaxLength: moderationNoteMaxLength,
    reasons: linkBlockReasons,
  };
  const withFindError = (findError: FindError) => ({ ...base, findError, details: null });
  if (input === null) {
    return { ...base, findError: null, details: null };
  }
  const code = codeFromInput(input);
  if (code === null) {
    return withFindError('required');
  }
  try {
    const { link, history } = await services.moderation.find(admin, code);
    return {
      ...base,
      findError: null,
      details: {
        link: toLinkView(link),
        owner: link.owner.username,
        blockedAt: link.blockedAt?.toISOString() ?? null,
        // The host of the target, to look up the entry that covers it.
        targetHost: hostnameOf(link.targetUrl),
        history: history.map((event) => ({
          id: event.id,
          action: event.action,
          reason: event.reason,
          note: event.note,
          adminUsername: event.adminUsername,
          createdAt: event.createdAt.toISOString(),
        })),
      },
    };
  } catch (error) {
    if (isDomainError(error) && error.code === 'not_found') {
      return withFindError('notFound');
    }
    throw error;
  }
}

/**
 * Blocks a link or lifts its block, then shows the link again. Every change is logged with
 * the admin and the link; the note stays out of the log.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const admin = requireAdmin(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const intent = formValue(form, 'intent');
  const linkId = formValue(form, 'linkId') ?? '';
  const code = formValue(form, 'code') ?? '';
  const note = formValue(form, 'note') ?? '';
  const back = (done?: 'blocked' | 'unblocked') =>
    `/admin?${new URLSearchParams({ code, ...(done === undefined ? {} : { done }) }).toString()}`;
  const failed = (error: ActionError, status = 400) => data({ intent, error, note }, { status });

  try {
    if (intent === 'block') {
      const reason = formValue(form, 'reason');
      if (!isLinkBlockReason(reason)) {
        return failed('reason');
      }
      await services.moderation.block(admin, linkId, { reason, note });
      logger.info({ adminId: admin.id, linkId, reason }, 'Link blocked');
      return redirect(back('blocked'), 303);
    }
    if (intent === 'unblock') {
      await services.moderation.unblock(admin, linkId, { note });
      logger.info({ adminId: admin.id, linkId }, 'Link unblocked');
      return redirect(back('unblocked'), 303);
    }
  } catch (error) {
    if (isValidationError(error)) {
      return failed('noteTooLong');
    }
    const conflict = moderationConflictOf(error);
    if (conflict === moderationConflicts.alreadyBlocked) {
      return failed('alreadyBlocked', 409);
    }
    if (conflict === moderationConflicts.notBlocked) {
      return failed('notBlocked', 409);
    }
    if (isDomainError(error) && error.code === 'not_found') {
      // Deleted in the meantime: the page says so.
      return redirect(back(), 303);
    }
    throw error;
  }
  throw requestError(request, 400);
}

/**
 * The admin area: find any link by its short link or code, see whose it is and what happened
 * to it, and block it or lift its block. Reachable from the account page of admins only.
 */
export default function Admin({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const navigation = useNavigation();
  const busyIntent =
    navigation.state === 'submitting' ? navigation.formData?.get('intent') : undefined;
  const { details } = loaderData;
  const error = actionData?.error;
  const errorText = error === undefined ? undefined : t(actionErrorMessages[error]);
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="account"
      pageTitle={details === null ? t('admin.title') : details.link.shortText}
    >
      <div className={formStyles.page}>
        <Link to="/account" className={cx(formStyles.navLink, 'text-action')}>
          {t('account.back')}
        </Link>
        <h1 className={formStyles.title}>{t('admin.title')}</h1>
        <div className={styles.reportActions}>
          <Link to="/admin/reports" className={cx(styles.action, 'text-action')}>
            {t('admin.reports.overviewLink')}
          </Link>
          <Link to="/admin/domains" className={cx(styles.action, 'text-action')}>
            {t('admin.domains.overviewLink')}
          </Link>
        </div>
        {loaderData.done === null ? null : (
          <p role="status" className={formStyles.status}>
            {t(loaderData.done === 'blocked' ? 'admin.block.done' : 'admin.unblock.done')}
          </p>
        )}
        <Form method="get" action="/admin" className={styles.find} role="search">
          <TextField
            type="text"
            name="code"
            label={t('admin.find.label')}
            hint={t('admin.find.hint', { example: loaderData.example })}
            defaultValue={loaderData.input}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            translate="no"
            error={
              loaderData.findError === null
                ? undefined
                : t(
                    loaderData.findError === 'required'
                      ? 'admin.find.required'
                      : 'admin.find.notFound',
                  )
            }
          />
          <Button type="submit" variant="secondary">
            {t('admin.find.submit')}
          </Button>
        </Form>
        {details === null ? null : (
          <section className={formStyles.section} aria-labelledby="link-title">
            <h2 id="link-title" className={formStyles.sectionTitle}>
              {t('admin.link.title', { code: details.link.code })}
            </h2>
            <dl className={styles.facts}>
              <div className={styles.fact}>
                <dt>{t('admin.link.owner')}</dt>
                <dd className={styles.mono} translate="no">
                  {details.owner}
                </dd>
              </div>
              <div className={styles.fact}>
                <dt>{t('admin.link.target')}</dt>
                <dd className={styles.mono} translate="no">
                  {details.link.targetUrl}
                </dd>
              </div>
              <div className={styles.fact}>
                <dt>{t('admin.link.titleLabel')}</dt>
                <dd>{details.link.title ?? t('admin.link.noTitle')}</dd>
              </div>
              <div className={styles.fact}>
                <dt>{t('admin.link.state')}</dt>
                <dd>
                  <Badge status={details.link.state}>
                    {t(`links.states.${details.link.state}`)}
                  </Badge>
                </dd>
              </div>
              <div className={styles.fact}>
                <dt>{t('admin.link.createdAt')}</dt>
                <dd>
                  <LocalDateTime value={details.link.createdAt} />
                </dd>
              </div>
              {details.link.targetBlocked ? (
                <div className={cx(styles.fact, styles.wide)}>
                  <dt>{t('admin.link.targetBlocked')}</dt>
                  <dd>
                    {t('admin.link.targetBlockedBody')}{' '}
                    {details.targetHost === null ? null : (
                      <Link
                        to={domainsHref({ search: details.targetHost })}
                        className="text-action"
                      >
                        {t('admin.link.targetBlockedLink')}
                      </Link>
                    )}
                  </dd>
                </div>
              ) : null}
              {details.blockedAt === null || details.link.blockReason === null ? null : (
                <>
                  <div className={styles.fact}>
                    <dt>{t('admin.link.blockedAt')}</dt>
                    <dd>
                      <LocalDateTime value={details.blockedAt} />
                    </dd>
                  </div>
                  <div className={styles.fact}>
                    <dt>{t('admin.link.reason')}</dt>
                    <dd>{t(`links.blockReasons.${details.link.blockReason}`)}</dd>
                  </div>
                </>
              )}
            </dl>
            {details.blockedAt !== null ? (
              <Form method="post" className={formStyles.form} noValidate>
                <h3 className={styles.formTitle}>{t('admin.unblock.title')}</h3>
                <p className={formStyles.body}>{t('admin.unblock.body')}</p>
                <CsrfField />
                <input type="hidden" name="intent" value="unblock" />
                <input type="hidden" name="linkId" value={details.link.id} />
                <input type="hidden" name="code" value={details.link.code} />
                <NoteField
                  maxLength={loaderData.noteMaxLength}
                  defaultValue={actionData?.intent === 'unblock' ? actionData.note : ''}
                  error={actionData?.intent === 'unblock' ? errorText : undefined}
                />
                <Button
                  type="submit"
                  busy={busyIntent === 'unblock'}
                  busyLabel={t('admin.unblock.busy')}
                >
                  {t('admin.unblock.submit')}
                </Button>
              </Form>
            ) : (
              <Form method="post" className={formStyles.form} noValidate>
                <h3 className={styles.formTitle}>{t('admin.block.title')}</h3>
                <p className={formStyles.body}>{t('admin.block.body')}</p>
                <CsrfField />
                <input type="hidden" name="intent" value="block" />
                <input type="hidden" name="linkId" value={details.link.id} />
                <input type="hidden" name="code" value={details.link.code} />
                <SelectField
                  name="reason"
                  label={t('admin.block.reason')}
                  required
                  defaultValue=""
                  options={[
                    { value: '', label: t('admin.block.choose') },
                    ...loaderData.reasons.map((reason) => ({
                      value: reason,
                      label: t(`links.blockReasons.${reason}`),
                    })),
                  ]}
                  error={
                    actionData?.intent === 'block' && error === 'reason' ? errorText : undefined
                  }
                />
                <NoteField
                  maxLength={loaderData.noteMaxLength}
                  defaultValue={actionData?.intent === 'block' ? actionData.note : ''}
                  error={
                    actionData?.intent === 'block' && error !== 'reason' ? errorText : undefined
                  }
                />
                <Button
                  type="submit"
                  variant="destructive"
                  busy={busyIntent === 'block'}
                  busyLabel={t('admin.block.busy')}
                >
                  {t('admin.block.submit')}
                </Button>
              </Form>
            )}
            <section className={styles.history} aria-labelledby="history-title">
              <h3 id="history-title" className={styles.formTitle}>
                {t('admin.history.title')}
              </h3>
              {details.history.length === 0 ? (
                <p className={formStyles.body}>{t('admin.history.empty')}</p>
              ) : (
                <ol className={styles.events}>
                  {details.history.map((event) => {
                    const by = event.adminUsername ?? t('admin.history.deletedAdmin');
                    return (
                      <li key={event.id} className={styles.event}>
                        <LocalDateTime value={event.createdAt} />
                        <p>
                          {event.action === 'block' && event.reason !== null
                            ? t('admin.history.block', {
                                admin: by,
                                reason: t(`links.blockReasons.${event.reason}`),
                              })
                            : t('admin.history.unblock', { admin: by })}
                        </p>
                        {event.note === null ? null : <p className={styles.note}>{event.note}</p>}
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </section>
        )}
      </div>
    </AppShell>
  );
}

function NoteField({
  maxLength,
  defaultValue,
  error,
}: {
  readonly maxLength: number;
  readonly defaultValue: string;
  readonly error: string | undefined;
}) {
  const { t } = useTranslator();
  return (
    <TextField
      type="text"
      name="note"
      label={t('admin.block.note')}
      hint={t('admin.block.noteHint', { count: maxLength })}
      autoComplete="off"
      defaultValue={defaultValue}
      error={error}
    />
  );
}
