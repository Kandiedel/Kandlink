// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider, useToast } from '../src/components/toast/Toast.tsx';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function CopyButton() {
  const toast = useToast();
  return (
    <button
      type="button"
      onClick={() => {
        toast.show('Copied');
      }}
    >
      Copy
    </button>
  );
}

describe('ToastProvider', () => {
  it('keeps an empty status region in the page', () => {
    render(
      <ToastProvider>
        <CopyButton />
      </ToastProvider>,
    );
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('shows a message, replaces its node for repeats and hides it after the duration', () => {
    render(
      <ToastProvider duration={3000}>
        <CopyButton />
      </ToastProvider>,
    );
    const status = screen.getByRole('status');
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(status.textContent).toBe('Copied');
    const first = status.firstElementChild;

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(status.firstElementChild).not.toBe(first);

    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(status.textContent).toBe('Copied');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(status.textContent).toBe('');
  });

  it('marks failures with their own tone', () => {
    function FailingCopy() {
      const toast = useToast();
      return (
        <button
          type="button"
          onClick={() => {
            toast.show('Could not copy', { tone: 'error' });
          }}
        >
          Copy
        </button>
      );
    }
    render(
      <ToastProvider>
        <CopyButton />
        <FailingCopy />
      </ToastProvider>,
    );
    const [success, failure] = screen.getAllByRole('button', { name: 'Copy' });
    if (success === undefined || failure === undefined) {
      throw new Error('Both buttons are rendered');
    }
    fireEvent.click(failure);
    expect(screen.getByRole('status').firstElementChild?.getAttribute('data-tone')).toBe('error');
    fireEvent.click(success);
    expect(screen.getByRole('status').firstElementChild?.getAttribute('data-tone')).toBe('success');
  });

  it('shows a server-rendered message on load', () => {
    render(<ToastProvider initialMessage="Link created">{null}</ToastProvider>);
    expect(screen.getByRole('status').textContent).toBe('Link created');
  });

  it('fails clearly outside a provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<CopyButton />)).toThrow('useToast must be used inside a ToastProvider');
  });
});
