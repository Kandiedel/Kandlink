import { BarChart, LinkLedger, SegmentedNav } from '../src/index.ts';
import { LinkActions } from './OverlayComponents.tsx';
import { PreviewLink, useSearch, withParam } from './PreviewLink.tsx';
import styles from './preview.module.css';

import type { LedgerRow } from '../src/index.ts';

const ranges = [
  { id: '24h', label: '24 h', points: 24 },
  { id: '7d', label: '7 days', points: 7 },
  { id: '30d', label: '30 days', points: 30 },
  { id: 'all', label: 'All time', points: 12 },
] as const;

/** Deterministic sample series, so the preview looks the same on every reload. */
function series(length: number, seed: number): number[] {
  return Array.from({ length }, (_, index) =>
    Math.round(40 + 35 * Math.sin((index + seed) * 0.9) + ((index * seed * 7) % 23)),
  );
}

const numberFormat = new Intl.NumberFormat('en');

const sampleRows: readonly Omit<LedgerRow, 'actions'>[] = [
  {
    id: '1',
    code: 'k7xQp2m',
    href: '?selected=k7xQp2m',
    target: 'example.org/blog/2026/12/how-we-rebuilt-our-onboarding-flow',
    clicks: numberFormat.format(4812),
    trend: series(14, 1),
    selected: true,
  },
  {
    id: '2',
    code: 'launch-day',
    href: '?selected=launch-day',
    target: 'shop.example.com/products/winter-collection-2026',
    clicks: numberFormat.format(2077),
    trend: series(14, 2),
    status: { status: 'alias', label: 'alias' },
  },
  {
    id: '3',
    code: 'Pz8mN4c',
    href: '?selected=Pz8mN4c',
    target: 'calendar.example.com/event/team-offsite',
    clicks: numberFormat.format(1204),
    trend: series(14, 3),
  },
  {
    id: '4',
    code: 'Hb4tWq9',
    href: '?selected=Hb4tWq9',
    target: 'docs.example.net/api/v2/authentication',
    clicks: numberFormat.format(391),
    trend: series(14, 5),
    status: { status: 'expired', label: 'expired' },
  },
  {
    id: '5',
    code: 'old-promo',
    href: '?selected=old-promo',
    target: 'shop.example.com/sale/autumn',
    clicks: numberFormat.format(2410),
    trend: series(14, 6),
    status: { status: 'disabled', label: 'disabled' },
  },
];

const ledgerRows: LedgerRow[] = sampleRows.map((row) => ({
  ...row,
  actions: <LinkActions code={row.code} />,
}));

const ledgerColumns = {
  code: 'Code',
  target: 'Target',
  trend: '7 days',
  clicks: 'Clicks',
  actions: 'Actions',
};

export function DataComponents() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const range = ranges.find((item) => item.id === params.get('range')) ?? ranges[1];
  const data = series(range.points, 4).map((value, index) => ({
    label: `${range.id === '24h' ? 'Hour' : 'Period'} ${String(index + 1)}`,
    value,
    displayValue: numberFormat.format(value),
  }));

  return (
    <>
      <section className={styles.section} aria-labelledby="chart">
        <h2 id="chart">Time range and bar chart</h2>
        <SegmentedNav
          label="Time range"
          linkComponent={PreviewLink}
          items={ranges.map((item) => ({
            id: item.id,
            href: withParam(search, 'range', item.id),
            label: item.label,
            current: item.id === range.id,
          }))}
        />
        <BarChart
          title={`Clicks, ${range.label}`}
          data={data}
          highlightIndex={data.length - 1}
          tableToggleLabel="Show as table"
          columnLabels={{ label: 'Period', value: 'Clicks' }}
        />
      </section>

      <section className={styles.section} aria-labelledby="ledger">
        <h2 id="ledger">Link ledger</h2>
        <LinkLedger caption="Your links" columns={ledgerColumns} rows={ledgerRows} />
        <p className={styles.muted}>The same ledger in a 26rem wide container:</p>
        <div className={styles.narrow}>
          <LinkLedger caption="Your links (narrow)" columns={ledgerColumns} rows={ledgerRows} />
        </div>
      </section>
    </>
  );
}
