// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { LogoMark, Wordmark } from '../src/brand/Logo.tsx';

afterEach(cleanup);

describe('LogoMark', () => {
  it('is an image with an accessible name when labelled', () => {
    render(<LogoMark label="Example" height={32} />);
    const mark = screen.getByRole('img', { name: 'Example' });
    expect(mark.getAttribute('fill')).toBe('currentColor');
    expect(mark.getAttribute('height')).toBe('32');
    expect(mark.querySelectorAll('path')).toHaveLength(3);
  });

  it('is hidden from assistive technology without a label', () => {
    const { container } = render(<LogoMark />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Wordmark', () => {
  it('shows the configured name in lowercase next to a decorative mark', () => {
    const { container } = render(<Wordmark name="Example" size="lg" />);
    expect(screen.getByText('example')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    const root = container.firstElementChild;
    expect(root?.getAttribute('class')).toMatch(/_lg_/);
  });

  it('never renders inline styles, which the Content Security Policy blocks', () => {
    const { container } = render(<Wordmark name="Example" size="xl" />);
    expect(container.querySelector('[style]')).toBeNull();
  });
});
