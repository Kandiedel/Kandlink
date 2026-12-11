// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { SegmentedNav } from '../src/components/segmented/SegmentedNav.tsx';

import type { LinkProps } from '../src/internal/link.tsx';

afterEach(cleanup);

const items = [
  { id: '24h', href: '?range=24h', label: '24 h' },
  { id: '7d', href: '?range=7d', label: '7 days', current: true },
  { id: 'all', href: '?range=all', label: 'All time' },
];

describe('SegmentedNav', () => {
  it('renders a named navigation of plain links and marks the current one', () => {
    render(<SegmentedNav label="Time range" items={items} />);
    const nav = screen.getByRole('navigation', { name: 'Time range' });
    const links = screen.getAllByRole('link');
    expect(nav.contains(links[0] ?? null)).toBe(true);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '?range=24h',
      '?range=7d',
      '?range=all',
    ]);
    expect(screen.getByRole('link', { name: '7 days' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: '24 h' }).getAttribute('aria-current')).toBeNull();
  });

  it('uses the given link component', () => {
    function RouterLink({ children, ...props }: LinkProps) {
      return (
        <a data-router="yes" {...props}>
          {children}
        </a>
      );
    }
    render(<SegmentedNav label="Time range" items={items} linkComponent={RouterLink} />);
    expect(screen.getByRole('link', { name: 'All time' }).getAttribute('data-router')).toBe('yes');
  });
});
