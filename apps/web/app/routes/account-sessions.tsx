import { Button, cx } from '@kandlink/ui';
import { Form, Link, redirect } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { LocalDateTime } from '../components/links/LocalDateTime.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { requestError } from '../lib/request-error.server.ts';
import { currentSessionToken, requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './account.module.css';
import formStyles from './links.module.css';

import type { Route } from './+types/account-sessions';

/** What the page says after an action, from the address it redirects to. */
const notices = ['ended', 'others', 'missing'] as const;
type Notice = (typeof notices)[number];

function isNotice(value: string | null): value is Notice {
  return notices.some((notice) => notice === value);
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const sessions = await services.sessions.list(user.id, currentSessionToken(context));
  const notice = new URL(request.url).searchParams.get('done');
  return {
    brandName: siteConfig.brand.name,
    username: user.username,
    notice: isNotice(notice) ? notice : null,
    sessions: sessions.map((session) => ({
      handle: session.handle,
      current: session.current,
      device: session.userAgentLabel,
      createdAt: session.createdAt.toISOString(),
      lastSeenAt: session.lastSeenAt.toISOString(),
    })),
  };
}

/**
 * Signs out one other device, or all of them. Only the user's own sessions can be named:
 * the handle is looked up among them, so a handle of someone else's session does nothing.
 * The current session is never ended here; signing out does that.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const current = currentSessionToken(context);
  const intent = formValue(form, 'intent');

  if (intent === 'others') {
    await services.sessions.endAllForUser(user.id, current ?? undefined);
    logger.info({ userId: user.id }, 'Other sessions ended');
    return redirect('/account/sessions?done=others', 303);
  }
  if (intent === 'end') {
    const ended = await services.sessions.endOne(
      user.id,
      formValue(form, 'session') ?? '',
      current,
    );
    if (ended) {
      logger.info({ userId: user.id }, 'Session ended');
    }
    return redirect(`/account/sessions?done=${ended ? 'ended' : 'missing'}`, 303);
  }
  throw requestError(request, 400);
}

const noticeMessages = {
  ended: 'account.sessions.ended',
  others: 'account.sessions.endedOthers',
  missing: 'account.sessions.missing',
} as const satisfies Record<Notice, string>;

export default function AccountSessions({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const { sessions, notice } = loaderData;
  const others = sessions.filter((session) => !session.current).length;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="account"
      pageTitle={t('account.sessions.title')}
    >
      <div className={formStyles.page}>
        <Link to="/account" className={cx(formStyles.navLink, 'text-action')}>
          {t('account.back')}
        </Link>
        <h1 className={formStyles.title}>{t('account.sessions.title')}</h1>
        <p className={formStyles.body}>{t('account.sessions.body')}</p>
        {notice === null ? null : (
          <p role="status" className={formStyles.status}>
            {t(noticeMessages[notice])}
          </p>
        )}
        <ul className={styles.sessions}>
          {sessions.map((session) => {
            const device = session.device ?? t('account.sessions.unknownDevice');
            return (
              <li key={session.handle} className={styles.session}>
                <div className={styles.sessionHead}>
                  <p className={styles.device}>{device}</p>
                  {session.current ? (
                    <p className={styles.currentTag}>{t('account.sessions.current')}</p>
                  ) : null}
                </div>
                <dl className={styles.sessionFacts}>
                  <div>
                    <dt>{t('account.sessions.signedIn')}</dt>
                    <dd>
                      <LocalDateTime value={session.createdAt} />
                    </dd>
                  </div>
                  <div>
                    <dt>{t('account.sessions.lastSeen')}</dt>
                    <dd>
                      <LocalDateTime value={session.lastSeenAt} />
                    </dd>
                  </div>
                </dl>
                {session.current ? null : (
                  <Form method="post" className={styles.sessionAction}>
                    <CsrfField />
                    <input type="hidden" name="intent" value="end" />
                    <input type="hidden" name="session" value={session.handle} />
                    <Button
                      type="submit"
                      variant="secondary"
                      aria-label={t('account.sessions.endLabel', { device })}
                    >
                      {t('account.sessions.end')}
                    </Button>
                  </Form>
                )}
              </li>
            );
          })}
        </ul>
        {others > 0 ? (
          <Form method="post" className={formStyles.form}>
            <CsrfField />
            <input type="hidden" name="intent" value="others" />
            <Button type="submit" variant="secondary">
              {t('account.sessions.endOthers')}
            </Button>
          </Form>
        ) : (
          <p className={formStyles.body}>{t('account.sessions.onlyThis')}</p>
        )}
      </div>
    </AppShell>
  );
}
