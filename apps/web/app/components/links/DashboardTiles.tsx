import { useTranslator } from '../../lib/i18n.ts';
import { MiniBars } from '../MiniBars.tsx';
import styles from './DashboardTiles.module.css';

export interface DashboardTilesProps {
  readonly tiles: {
    /** All clicks of all links. */
    readonly totalClicks: number;
    /** Clicks of the last 7 days. */
    readonly last7: number;
    /** Change against the 7 days before, in percent; `null` when there were no clicks then. */
    readonly change: number | null;
    readonly activeLinks: number;
    /** Clicks per day over the last 30 days, oldest first. */
    readonly trend: readonly number[];
  };
}

/** The numbers at the top of the dashboard: total, last week with its change, active, trend. */
export function DashboardTiles({ tiles }: DashboardTilesProps) {
  const { t, formatNumber, locale } = useTranslator();
  const percent = locale === 'de' ? ' %' : '%';
  const change =
    tiles.change === null
      ? null
      : `${tiles.change > 0 ? '+' : ''}${formatNumber(tiles.change)}${percent}`;
  return (
    <section aria-label={t('home.tiles.label')}>
      <dl className={styles.tiles}>
        <div className={styles.tile}>
          <dt>{t('home.tiles.totalClicks')}</dt>
          <dd className={styles.value}>{formatNumber(tiles.totalClicks)}</dd>
        </div>
        <div className={styles.tile}>
          <dt>{t('home.tiles.last7')}</dt>
          <dd className={styles.value}>
            {formatNumber(tiles.last7)}
            {change === null ? null : (
              <>
                {' '}
                <span className={styles.change} data-direction={Math.sign(tiles.change ?? 0)}>
                  <span aria-hidden="true">{change}</span>
                  <span className="visually-hidden">{t('home.tiles.change', { change })}</span>
                </span>
              </>
            )}
          </dd>
        </div>
        <div className={styles.tile}>
          <dt>{t('home.tiles.activeLinks')}</dt>
          <dd className={styles.value}>{formatNumber(tiles.activeLinks)}</dd>
        </div>
        <div className={styles.tile}>
          <dt>{t('home.tiles.trend')}</dt>
          <dd className={styles.trend}>
            <MiniBars values={tiles.trend} label={t('home.tiles.trendLabel')} />
          </dd>
        </div>
      </dl>
    </section>
  );
}
