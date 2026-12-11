// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Button } from '../src/components/button/Button.tsx';

afterEach(cleanup);

describe('Button', () => {
  it('renders a native button with the given type', () => {
    render(<Button type="submit">Create link</Button>);
    const button = screen.getByRole('button', { name: 'Create link' });
    expect(button.getAttribute('type')).toBe('submit');
    expect(button.getAttribute('aria-busy')).toBeNull();
  });

  it('calls onClick when idle', () => {
    const onClick = vi.fn();
    render(
      <Button type="button" onClick={onClick}>
        Copy
      </Button>,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('stays focusable but ignores activation and form submission while busy', () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" busy busyLabel="Saving" onClick={onClick}>
          Save
        </Button>
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Save Saving' });
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('applies the variant class and keeps custom classes', () => {
    render(
      <Button type="button" variant="destructive" className="extra">
        Delete
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button.className).toContain('destructive');
    expect(button.className).toContain('extra');
  });

  it('is disabled natively when disabled', () => {
    render(
      <Button type="button" disabled>
        Save
      </Button>,
    );
    expect(screen.getByRole('button').hasAttribute('disabled')).toBe(true);
  });
});
