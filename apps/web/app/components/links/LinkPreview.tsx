import { Badge, Button, ButtonLink, cx, Ticket, TicketTear } from '@kandlink/ui';
import { useId } from 'react';
import { Link } from 'react-router';

import { useTranslator } from '../../lib/i18n.ts';
import { displayAddress } from '../../lib/link-view.ts';
import { MiniBars } from '../MiniBars.tsx';
import { RouterLink } from '../RouterLink.tsx';
import styles from './LinkPreview.module.css';

import type { LinkView } from '../../lib/link-view.ts';

export interface LinkPreviewProps {
  readonly link: Pick<
    LinkView,
    'id' | 'code' | 'title' | 'shortUrl' | 'shortText' | 'targetUrl' | 'state'
  > & {
    readonly clicks: number;
    readonly trend: readonly number[];
  };
  readonly onCopy: () => void;
  readonly onClose: () => void;
}

/** Days of the trend that the figure of the ticket adds up. */
const recentDays = 7;

/**
 * The selected link as a ticket next to the ledger, from `lg` up: its code, address, clicks
 * of the last week and the 14-day trend, with copying and the way to its page and statistics.
 * It shows only what the ledger already loaded, so it appears at once and needs no request of
 * its own.
 */
export function LinkPreview({ link, onCopy, onClose }: LinkPreviewProps) {
  const { t, formatNumber } = useTranslator();
  const headingId = useId();
  const recent = link.trend.slice(-recentDays).reduce((sum, value) => sum + value, 0);
  return (
    <Ticket as="aside" aria-labelledby={headingId} className={styles.preview}>
      <div className={styles.top}>
        <p id={headingId} className={styles.label}>
          {t('links.preview.selected')}
        </p>
        <button type="button" className={styles.close} onClick={onClose}>
          {t('links.preview.close')}
        </button>
      </div>
      <div className={styles.identity}>
        {link.title === null ? null : <p className={styles.name}>{link.title}</p>}
        <p className={styles.code} translate="no">
          {link.code}
        </p>
        {link.state === 'active' ? null : (
          <Badge status={link.state} className={cx(styles.badge)}>
            {t(`links.states.${link.state}`)}
          </Badge>
        )}
        <p className={styles.address}>
          <span aria-hidden="true">→</span>
          <span className={styles.target} translate="no">
            {displayAddress(link.targetUrl)}
          </span>
        </p>
      </div>
      <TicketTear />
      <dl className={styles.figures}>
        <div className={styles.figure}>
          <dt>{t('links.preview.last7')}</dt>
          <dd className={styles.value}>{formatNumber(recent)}</dd>
        </div>
        <div className={styles.figure}>
          <dt>{t('links.preview.clicks')}</dt>
          <dd className={styles.small}>{formatNumber(link.clicks)}</dd>
        </div>
      </dl>
      <MiniBars key={link.id} tone="inverse" values={link.trend} />
      <div className={styles.buttons}>
        <Button type="button" onClick={onCopy}>
          {t('links.copy.button')}
        </Button>
        <ButtonLink href={`/links/${link.id}`} variant="secondary" linkComponent={RouterLink}>
          {t('links.preview.details')} <span aria-hidden="true">→</span>
        </ButtonLink>
      </div>
      <Link to={`/links/${link.id}/stats`} className={cx(styles.statistics, 'text-action')}>
        {t('links.preview.statistics')}
      </Link>
    </Ticket>
  );
}
