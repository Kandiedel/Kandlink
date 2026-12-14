import { Ticket, TicketTear } from '@kandlink/ui';
import { useId } from 'react';

import { useTranslator } from '../../lib/i18n.ts';
import styles from './LinkTicket.module.css';

import type { LinkView } from '../../lib/link-view.ts';

export interface LinkTicketProps {
  readonly link: Pick<LinkView, 'shortUrl' | 'shortText' | 'targetUrl'>;
}

/**
 * A link as a ticket: the short link on top, the long address below the tear line, and how
 * much shorter it got (when it did: a short address can be shorter than its short link). The short link is a real link, so it can be opened or copied from the
 * browser's context menu.
 */
export function LinkTicket({ link }: LinkTicketProps) {
  const { t, formatNumber } = useTranslator();
  const headingId = useId();
  return (
    <Ticket as="section" aria-labelledby={headingId} className={styles.ticket}>
      <div className={styles.part}>
        <h2 id={headingId} className={styles.label}>
          {t('links.ticket.short')}
        </h2>
        <a href={link.shortUrl} className={styles.short} translate="no">
          {link.shortText}
        </a>
      </div>
      <TicketTear />
      <div className={styles.part}>
        <h3 className={styles.label}>{t('links.ticket.long')}</h3>
        <p className={styles.long} translate="no">
          {link.targetUrl}
        </p>
      </div>
      {link.targetUrl.length > link.shortText.length ? (
        <p className={styles.comparison}>
          {t('links.ticket.comparison', {
            long: formatNumber(link.targetUrl.length),
            short: formatNumber(link.shortText.length),
          })}
        </p>
      ) : null}
    </Ticket>
  );
}
