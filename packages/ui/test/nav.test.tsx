// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { TabBar, TicketNav } from '../src/components/nav/AppNav.tsx';

import type { LinkProps } from '../src/internal/link.tsx';

afterEach(cleanup);

const items = [
  { id: 'links', href: '/links', label: 'Links', count: '128', current: true },
  { id: 'stats', href: '/stats', label: 'Statistics' },
  { id: 'keys', href: '/keys', label: 'API keys' },
];

describe('TicketNav', () => {
  it('renders a named landmark with brand, sections, search and account', () => {
    render(
      <TicketNav
        label="App"
        items={items}
        brand={<a href="/">Home</a>}
        search={<search aria-label="Links">field</search>}
        account={<span>finn</span>}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'App' });
    const links = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(links).toEqual(['Home', 'Links128', 'Statistics', 'API keys']);
    expect(within(nav).getByText('field')).toBeTruthy();
    expect(within(nav).getByText('finn')).toBeTruthy();
  });

  it('marks only the current section', () => {
    render(<TicketNav label="App" items={items} brand={null} />);
    expect(screen.getByRole('link', { name: 'Links 128' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(
      screen.getByRole('link', { name: 'Statistics' }).getAttribute('aria-current'),
    ).toBeNull();
  });
});

describe('TabBar', () => {
  it('renders the sections without counts and marks the current one', () => {
    render(<TabBar label="App" items={items} />);
    const nav = screen.getByRole('navigation', { name: 'App' });
    const current = within(nav).getByRole('link', { name: 'Links' });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(current.getAttribute('href')).toBe('/links');
    expect(within(nav).getAllByRole('link')).toHaveLength(3);
  });

  it('uses the given link component', () => {
    function RouterLink({ children, ...props }: LinkProps) {
      return (
        <a data-router="yes" {...props}>
          {children}
        </a>
      );
    }
    render(<TabBar label="App" items={items} linkComponent={RouterLink} />);
    expect(screen.getByRole('link', { name: 'API keys' }).getAttribute('data-router')).toBe('yes');
  });
});
