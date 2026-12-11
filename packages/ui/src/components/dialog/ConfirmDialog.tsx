import { useId, useState } from 'react';

import { Button } from '../button/Button.tsx';
import { TextField } from '../field/Field.tsx';
import { Dialog } from './Dialog.tsx';

import type { ReactNode } from 'react';

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  /** Runs once the user typed the expected value and confirmed. */
  readonly onConfirm: () => void;
  readonly title: ReactNode;
  /** What will happen, for example which link and how many clicks are deleted. */
  readonly description: ReactNode;
  /** The value the user must type, usually the short code. Compared exactly. */
  readonly confirmValue: string;
  /** Label of the input, for example "Type the code to confirm". */
  readonly inputLabel: ReactNode;
  readonly confirmLabel: ReactNode;
  readonly cancelLabel: ReactNode;
  readonly closeLabel: string;
}

/**
 * Confirmation for a destructive action: the user types the value (usually the short code)
 * before the confirm button becomes available. The typed value is cleared every time the
 * dialog opens.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmValue,
  inputLabel,
  confirmLabel,
  cancelLabel,
  closeLabel,
}: ConfirmDialogProps) {
  const formId = useId();
  const [typed, setTyped] = useState('');
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTyped('');
    }
  }
  const matches = typed === confirmValue;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      closeLabel={closeLabel}
      role="alertdialog"
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button type="submit" variant="destructive" form={formId} disabled={!matches}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (matches) {
            onConfirm();
          }
        }}
      >
        <TextField
          label={inputLabel}
          type="text"
          name="confirm"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          // The HTML spec recommends autofocus to pick the first control in a modal dialog.
          // eslint-disable-next-line jsx-a11y/no-autofocus -- See the comment above.
          autoFocus
          value={typed}
          onChange={(event) => {
            setTyped(event.currentTarget.value);
          }}
        />
      </form>
    </Dialog>
  );
}
