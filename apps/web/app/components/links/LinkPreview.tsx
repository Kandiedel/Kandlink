import { Badge, Button, cx, Sparkline } from '@kandlink/ui';
import { useId } from 'react';
import { Link } from 'react-router';

import { useTranslator } from '../../lib/i18n.ts';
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

/**
 * A small preview of the selected link next to the ledger, from `lg` up: short link, address,
 * clicks and the 14-day trend, with the way to its page and its statistics. It shows only what
 * the ledger already loaded, so it appears at once and needs no request of its own.
 */
export function LinkPreview({ link, onCopy, onClose }: LinkPreviewProps) {
  const { t, formatNumber } = useTranslator();
  const headingId = useId();
  const recent = link.trend.reduce((sum, value) => sum + value, 0);
  return (
    <aside className={styles.preview} aria-labelledby={headingId}>
      <div className={styles.head}>
        <h3 id={headingId} className={styles.title}>
          <span className="visually-hidden">{t('links.preview.label')} </span>
          {link.title ?? (
            <span className={styles.code} translate="no">
              {link.code}
            </span>
          )}
        </h3>
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('links.preview.close')}
        </Button>
      </div>
      {link.state === 'active' ? null : (
        <Badge status={link.state} className={cx(styles.badge)}>
          {t(`links.states.${link.state}`)}
        </Badge>
      )}
      <div className={styles.short}>
        <a href={link.shortUrl} className={styles.shortLink} translate="no">
          {link.shortText}
        </a>
        <Button type="button" variant="secondary" onClick={onCopy}>
          {t('links.copy.button')}
        </Button>
      </div>
      <p className={styles.target} translate="no">
        {link.targetUrl}
      </p>
      <dl className={styles.figures}>
        <div className={styles.figure}>
          <dt>{t('links.preview.clicks')}</dt>
          <dd className={styles.value}>{formatNumber(link.clicks)}</dd>
        </div>
        <div className={styles.figure}>
          <dt>{t('links.preview.recent')}</dt>
          <dd className={styles.value}>{formatNumber(recent)}</dd>
          <dd className={styles.trend}>
            <Sparkline
              values={link.trend}
              width={120}
              height={28}
              tone={link.state === 'active' ? 'accent' : 'muted'}
            />
          </dd>
        </div>
      </dl>
      <div className={styles.actions}>
        <Link to={`/links/${link.id}`} className={cx(styles.action, 'text-action')}>
          {t('links.preview.details')}
        </Link>
        <Link to={`/links/${link.id}/stats`} className={cx(styles.action, 'text-action')}>
          {t('links.preview.statistics')}
        </Link>
      </div>
    </aside>
  );
}
