import { Ticket } from '@kandlink/ui';
import { useId } from 'react';

import { useTranslator } from '../../lib/i18n.ts';
import { LinkBadges } from './LinkBadges.tsx';
import { LocalDateTime } from './LocalDateTime.tsx';
import styles from './LinkTicket.module.css';
import { QrDownloadLink, qrCodeHref } from './QrCode.tsx';

import type { LinkView } from '../../lib/link-view.ts';
import type { ReactNode } from 'react';

export interface LinkTicketProps {
  readonly link: LinkView;
  /** The buttons under the facts: copying, editing, pausing and deleting. */
  readonly actions: ReactNode;
}

/**
 * A link as a ticket: its code and state, the facts about it, where it leads and the buttons
 * for it on the left; the QR code behind the tear line on the right (below it on phones).
 * The code is a real link to the short link, so it can be opened or copied from the browser's
 * context menu; the host in front of it is only read out.
 */
export function LinkTicket({ link, actions }: LinkTicketProps) {
  const { t, formatNumber } = useTranslator();
  const headingId = useId();
  const prefix = link.shortText.slice(0, link.shortText.length - link.code.length);
  const qr = (
    <>
      <img
        src={qrCodeHref(link.id)}
        alt={t('links.qr.alt', { short: link.shortText })}
        width="240"
        height="240"
        loading="lazy"
        className={styles.image}
      />
      <QrDownloadLink linkId={link.id} />
    </>
  );
  return (
    <Ticket as="section" aria-labelledby={headingId} className={styles.ticket}>
      <h2 id={headingId} className="visually-hidden">
        {t('links.ticket.short')}
      </h2>
      <div className={styles.layout}>
        <div className={styles.main}>
          <div className={styles.identity}>
            <h1 className={styles.code}>
              <a href={link.shortUrl} translate="no">
                <span className="visually-hidden">{prefix}</span>
                {link.code}
              </a>
            </h1>
            <LinkBadges link={link} showActive />
          </div>
          <dl className={styles.facts}>
            <div className={styles.fact}>
              <dt>{t('links.page.createdAt')}</dt>
              <dd>
                <LocalDateTime value={link.createdAt} />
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
              <dt>{t('links.page.shortening')}</dt>
              <dd className={styles.mono}>
                {formatNumber(link.targetUrl.length)} <span aria-hidden="true">→</span>
                <span className="visually-hidden">{t('links.page.shorteningTo')}</span>{' '}
                {formatNumber(link.shortText.length)}
              </dd>
            </div>
            <div className={styles.fact}>
              <dt>{t('links.page.titleLabel')}</dt>
              <dd>{link.title ?? t('links.page.none')}</dd>
            </div>
            <div className={styles.target}>
              <dt>{t('links.page.target')}</dt>
              <dd className={styles.long} translate="no">
                {link.targetUrl}
              </dd>
            </div>
          </dl>
          <div className={styles.actions}>{actions}</div>
        </div>
        <div className={styles.tear} aria-hidden="true" />
        {/* Wide: beside the facts. Narrow: behind a disclosure, like the options of the new-link form. */}
        <div id="qr" className={styles.qr}>
          <div className={styles.qrBeside}>{qr}</div>
          <details className={styles.qrFold}>
            <summary className={styles.summary}>{t('links.qr.title')}</summary>
            <div className={styles.qrBody}>{qr}</div>
          </details>
        </div>
      </div>
    </Ticket>
  );
}
