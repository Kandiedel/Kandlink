// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from '../src/components/dialog/ConfirmDialog.tsx';
import { Dialog } from '../src/components/dialog/Dialog.tsx';

afterEach(cleanup);

function dialogElement(): HTMLDialogElement {
  const element = document.querySelector('dialog');
  if (element === null) {
    throw new Error('no dialog rendered');
  }
  return element;
}

describe('Dialog', () => {
  it('opens as a modal with title, description and footer, and closes when open turns false', () => {
    const { rerender } = render(
      <Dialog
        open
        onClose={vi.fn()}
        title="New link"
        description="Paste a long URL."
        closeLabel="Close"
        footer={<button type="button">Create</button>}
      >
        <p>Body</p>
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog', { name: 'New link' });
    expect(dialogElement().open).toBe(true);
    expect(
      document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Paste a long URL.');
    expect(screen.getByRole('button', { name: 'Create' })).toBeTruthy();

    rerender(
      <Dialog open={false} onClose={vi.fn()} title="New link" closeLabel="Close">
        <p>Body</p>
      </Dialog>,
    );
    expect(dialogElement().open).toBe(false);
  });

  it('asks to close on Escape, the close button and a backdrop click', () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="New link" closeLabel="Close">
        <p>Body</p>
      </Dialog>,
    );
    const cancel = new Event('cancel', { cancelable: true });
    dialogElement().dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(dialogElement().open).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.pointerDown(dialogElement());
    fireEvent.click(dialogElement());
    fireEvent.click(screen.getByText('Body'));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('stays open when a press that began inside ends on the backdrop', () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="New link" closeLabel="Close">
        <p>Body</p>
      </Dialog>,
    );
    // Selecting text in a field and letting go outside ends in a click on the dialog element.
    fireEvent.pointerDown(screen.getByText('Body'));
    fireEvent.click(dialogElement());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not close an alert dialog on a backdrop click', () => {
    const onClose = vi.fn();
    render(
      <Dialog
        open
        onClose={onClose}
        title="Delete link?"
        description="This cannot be undone."
        closeLabel="Close"
        role="alertdialog"
      />,
    );
    expect(screen.getByRole('alertdialog', { name: 'Delete link?' })).toBeTruthy();
    fireEvent.pointerDown(dialogElement());
    fireEvent.click(dialogElement());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes an alert dialog on a backdrop click when asked to', () => {
    const onClose = vi.fn();
    render(
      <Dialog
        open
        onClose={onClose}
        title="Delete link?"
        description="This cannot be undone."
        closeLabel="Close"
        role="alertdialog"
        closeOnBackdrop
      />,
    );
    fireEvent.pointerDown(dialogElement());
    fireEvent.click(dialogElement());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ConfirmDialog', () => {
  function renderConfirm(open: boolean, onConfirm = vi.fn()) {
    const props = {
      onClose: vi.fn(),
      onConfirm,
      title: 'Delete link?',
      description: 'All clicks are deleted.',
      confirmValue: 'old-promo',
      inputLabel: 'Type the code to confirm',
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      closeLabel: 'Close',
    };
    const result = render(<ConfirmDialog open={open} {...props} />);
    return {
      onConfirm,
      reopen: () => {
        result.rerender(<ConfirmDialog open={false} {...props} />);
        result.rerender(<ConfirmDialog open {...props} />);
      },
    };
  }

  it('enables the destructive action only for the exact value', () => {
    const { onConfirm } = renderConfirm(true);
    const input = screen.getByLabelText('Type the code to confirm');
    const confirm = screen.getByRole('button', { name: 'Delete' });
    expect(confirm.hasAttribute('disabled')).toBe(true);

    fireEvent.change(input, { target: { value: 'old-pro' } });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.change(input, { target: { value: 'Old-promo' } });
    expect(confirm.hasAttribute('disabled')).toBe(true);

    fireEvent.change(input, { target: { value: 'old-promo' } });
    expect(confirm.hasAttribute('disabled')).toBe(false);
    fireEvent.submit(input.closest('form') ?? input);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('clears the typed value when it opens again', () => {
    const { reopen } = renderConfirm(true);
    fireEvent.change(screen.getByLabelText('Type the code to confirm'), {
      target: { value: 'old-promo' },
    });
    reopen();
    expect(screen.getByLabelText<HTMLInputElement>('Type the code to confirm').value).toBe('');
  });
});
