import { cx } from '@kandlink/ui';
import { Link } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CopyButton } from '../components/links/CopyButton.tsx';
import { LinkBadges } from '../components/links/LinkBadges.tsx';
import { LinkTicket } from '../components/links/LinkTicket.tsx';
import { LocalDateTime } from '../components/links/LocalDateTime.tsx';
import { QrCode } from '../components/links/QrCode.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { linkErrorResponse, toLinkView } from '../lib/links.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './links.module.css';

import type { Route } from './+types/link';

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const { searchParams } = new URL(request.url);
  try {
    const link = await services.links.get(user, params.id);
    return {
      brandName: siteConfig.brand.name,
      username: user.username,
      link: toLinkView(link),
      created: searchParams.get('created') === '1',
      saved: searchParams.get('saved') === '1',
    };
  } catch (error) {
    throw linkErrorResponse(request, error);
  }
}

/**
 * One link: the short link next to the long one with a copy button, its state and dates, its
 * QR code, and the ways to its statistics, to editing and to deleting it. New links land
 * here.
 */
export default function LinkPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const { link } = loaderData;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={link.shortText}
    >
      <div className={styles.page}>
        <Link to="/" className={cx(styles.navLink, 'text-action')}>
          {t('links.page.back')}
        </Link>
        <h1 className={styles.title}>
          {link.title ?? <span className={styles.code}>{link.code}</span>}
        </h1>
        {loaderData.created ? (
          <p role="status" className={styles.status}>
            {t('links.page.created')}
          </p>
        ) : null}
        {loaderData.saved ? (
          <p role="status" className={styles.status}>
            {t('links.page.saved')}
          </p>
        ) : null}
        {link.blockReason !== null || link.targetBlocked ? (
          <section className={styles.blocked} aria-labelledby="blocked-title">
            <h2 id="blocked-title" className={styles.sectionTitle}>
              {t('links.page.blockedTitle')}
            </h2>
            <p>
              {link.blockReason === null
                ? t('links.page.targetBlockedBody')
                : t('links.page.blockedBody', {
                    reason: t(`links.blockReasons.${link.blockReason}`),
                  })}
            </p>
          </section>
        ) : null}
        <LinkTicket link={link} />
        <div className={styles.actions}>
          <CopyButton link={link} />
        </div>
        <dl className={styles.facts}>
          <div className={styles.fact}>
            <dt>{t('links.page.state')}</dt>
            <dd>
              <LinkBadges link={link} showActive />
            </dd>
          </div>
          <div className={styles.fact}>
            <dt>{t('links.page.expires')}</dt>
            <dd>
              {link.expiresAt === null ? (
                t('links.page.never')
              ) : (
                <LocalDateTime value={link.expiresAt} />
              )}
            </dd>
          </div>
          <div className={styles.fact}>
            <dt>{t('links.page.createdAt')}</dt>
            <dd>
              <LocalDateTime value={link.createdAt} />
            </dd>
          </div>
        </dl>
        <section id="qr" aria-labelledby="qr-title" className={styles.section}>
          <h2 id="qr-title" className={styles.sectionTitle}>
            {t('links.qr.title')}
          </h2>
          <QrCode link={link} withDownload />
        </section>
        <div className={styles.actions}>
          <Link to={`/links/${link.id}/stats`} className={cx(styles.navLink, 'text-action')}>
            {t('links.page.statistics')}
          </Link>
          {link.state === 'blocked' ? null : (
            <Link to={`/links/${link.id}/edit`} className={cx(styles.navLink, 'text-action')}>
              {t('links.page.edit')}
            </Link>
          )}
          <Link
            to={`/links/${link.id}/delete`}
            className={cx(styles.destructiveLink, 'text-action')}
          >
            {t('links.page.delete')}
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
