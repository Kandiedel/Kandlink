// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { createRoutesStub, data } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { ErrorPage } from '../app/components/ErrorPage.tsx';
import { errorView } from '../app/lib/errors.ts';

import type { Preferences } from '@kandlink/i18n';

afterEach(cleanup);

describe('errorView', () => {
  it.each([
    [new Error('boom'), { status: 500, kind: 'server' }],
    ['a string', { status: 500, kind: 'server' }],
    [undefined, { status: 500, kind: 'server' }],
  ])('treats unexpected errors (%j) as server errors', (error, view) => {
    expect(errorView(error)).toEqual(view);
  });

  it.each([
    [404, 'Page not found'],
    [400, 'Request not processed'],
    [405, 'Request not processed'],
    [429, 'Too many requests'],
    [500, 'Something went wrong'],
    [502, 'Something went wrong'],
    [503, 'Temporarily unavailable'],
  ] as const)('shows status %i as "%s"', async (status, title) => {
    const Stub = createRoutesStub([
      {
        path: '/',
        loader: () => {
          throw data(null, { status });
        },
        Component: () => null,
        ErrorBoundary({ error }: { error: unknown }) {
          return <ErrorPage {...errorView(error)} brandName="Testbrand" />;
        },
      },
    ]);
    render(<Stub />);
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeDefined();
    expect(screen.getByText(String(status))).toBeDefined();
  });
});

function renderFailingPage(error: unknown, preferences?: Preferences) {
  const Stub = createRoutesStub([
    {
      id: 'root',
      path: '/',
      loader: () => ({ preferences, brandName: 'Testbrand' }),
      Component() {
        throw error;
      },
      ErrorBoundary({ error: caught }: { error: unknown }) {
        return <ErrorPage {...errorView(caught)} brandName="Testbrand" />;
      },
    },
  ]);
  render(<Stub />);
}

describe('ErrorPage', () => {
  it('shows a generic message and never the error details', async () => {
    renderFailingPage(new Error('connect ECONNREFUSED db.internal:5432 password=hunter2'));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Something went wrong' }),
    ).toBeDefined();
    expect(screen.getByText('500')).toBeDefined();
    expect(document.body.textContent).not.toMatch(/ECONNREFUSED|hunter2|db\.internal/);
  });

  it('offers a full page load back to the start page', async () => {
    renderFailingPage(new Error('boom'));
    const home = await screen.findByRole('link', { name: 'Go to the start page' });
    expect(home.getAttribute('href')).toBe('/');
  });

  it('is translated', async () => {
    renderFailingPage(new Error('boom'), { locale: 'de', theme: 'dark' });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Etwas ist schiefgelaufen' }),
    ).toBeDefined();
    expect(screen.getByRole('link', { name: 'Zur Startseite' })).toBeDefined();
  });
});
