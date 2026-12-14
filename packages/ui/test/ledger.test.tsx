// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { LinkLedger } from '../src/components/ledger/LinkLedger.tsx';

import type { LedgerRow } from '../src/components/ledger/LinkLedger.tsx';
import type { LinkProps } from '../src/internal/link.tsx';
import type { ReactNode } from 'react';

afterEach(cleanup);

const columns = {
  code: 'Code',
  target: 'Target',
  trend: '7 days',
  clicks: 'Clicks',
  actions: 'Actions',
};

const rows: LedgerRow[] = [
  {
    id: '1',
    code: 'k7xQp2m',
    href: '/links/k7xQp2m',
    target: 'example.org/blog/a-very-long-path',
    clicks: '4,812',
    trend: [1, 3, 2],
    selected: true,
    actions: <button type="button">More for k7xQp2m</button>,
  },
  {
    id: '2',
    code: 'old-promo',
    href: '/links/old-promo',
    target: 'shop.example.com/sale',
    clicks: '2,410',
    trend: [5, 0, 0],
    status: { status: 'disabled', label: 'disabled' },
  },
];

function renderLedger(linkComponent?: (props: LinkProps) => ReactNode) {
  return render(
    <LinkLedger
      caption="Your links"
      columns={columns}
      rows={rows}
      {...(linkComponent === undefined ? {} : { linkComponent })}
    />,
  );
}

describe('LinkLedger', () => {
  it('is a captioned table with column headers and one row per link', () => {
    renderLedger();
    const table = screen.getByRole('table', { name: 'Your links' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(headers).toEqual(['Code', 'Target', '7 days', 'Clicks', 'Actions']);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
  });

  it('links each code to its detail view and marks the selected one', () => {
    renderLedger();
    const selected = screen.getByRole('link', { name: 'k7xQp2m' });
    expect(selected.getAttribute('href')).toBe('/links/k7xQp2m');
    expect(selected.getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('link', { name: 'old-promo' }).getAttribute('aria-current')).toBeNull();
    expect(selected.closest('tr')?.hasAttribute('data-selected')).toBe(true);
  });

  it('keeps the full target in the DOM and shows clicks and actions', () => {
    renderLedger();
    expect(screen.getByText('example.org/blog/a-very-long-path')).toBeTruthy();
    expect(screen.getByText('4,812')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More for k7xQp2m' })).toBeTruthy();
  });

  it('shows the title above the target when a link has one', () => {
    render(
      <LinkLedger
        caption="Your links"
        columns={columns}
        rows={[
          {
            id: '3',
            code: 'summer',
            href: '/links/summer',
            target: 'shop.example.com/sale',
            title: 'Summer sale',
            clicks: '12',
            trend: [1, 2, 3],
          },
        ]}
      />,
    );
    const cell = screen.getByText('Summer sale').closest('td');
    expect(cell?.textContent).toBe('Summer saleshop.example.com/sale');
  });

  it('mutes inactive links and shows their status as text', () => {
    renderLedger();
    const row = screen.getByRole('link', { name: 'old-promo' }).closest('tr');
    expect(row?.hasAttribute('data-inactive')).toBe(true);
    expect(within(row ?? document.body).getByText('disabled')).toBeTruthy();
    expect(row?.querySelector('svg')?.getAttribute('class')).toContain('muted');
  });

  it('uses the given link component', () => {
    renderLedger(({ children, ...props }) => (
      <a data-router="yes" {...props}>
        {children}
      </a>
    ));
    expect(screen.getByRole('link', { name: 'k7xQp2m' }).getAttribute('data-router')).toBe('yes');
  });
});
