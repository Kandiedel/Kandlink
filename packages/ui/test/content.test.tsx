// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Badge, badgeStatuses } from '../src/components/badge/Badge.tsx';
import { EmptyState } from '../src/components/empty-state/EmptyState.tsx';
import { Ticket, TicketTear } from '../src/components/ticket/Ticket.tsx';

afterEach(cleanup);

describe('Badge', () => {
  it.each(badgeStatuses)('renders the %s status with its text', (status) => {
    render(<Badge status={status}>{`label ${status}`}</Badge>);
    const badge = screen.getByText(`label ${status}`);
    expect(badge.getAttribute('data-status')).toBe(status);
    expect(badge.className).toContain(status);
  });
});

describe('Ticket', () => {
  it('renders the chosen element with its accessible name', () => {
    render(
      <Ticket as="aside" aria-label="Selected link" size="sm">
        <span>abc123</span>
        <TicketTear />
        <span>42 clicks</span>
      </Ticket>,
    );
    const ticket = screen.getByRole('complementary', { name: 'Selected link' });
    expect(ticket.tagName).toBe('ASIDE');
    expect(ticket.className).toContain('sm');
    const tear = ticket.querySelector('[aria-hidden="true"]');
    expect(tear).not.toBeNull();
  });

  it('defaults to a large div', () => {
    const { container } = render(<Ticket>content</Ticket>);
    const ticket = container.firstElementChild;
    expect(ticket?.tagName).toBe('DIV');
    expect(ticket?.className).toContain('lg');
  });
});

describe('EmptyState', () => {
  it('shows the message, a heading at the chosen level and one action', () => {
    render(
      <EmptyState title="No links yet" headingLevel={3} action={<a href="/new">Create link</a>}>
        Paste a long URL to start.
      </EmptyState>,
    );
    expect(screen.getByRole('heading', { level: 3, name: 'No links yet' })).toBeTruthy();
    expect(screen.getByText('Paste a long URL to start.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Create link' })).toBeTruthy();
  });

  it('keeps the motif decorative and renders no heading without a title', () => {
    const { container } = render(<EmptyState>Nothing here.</EmptyState>);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});
