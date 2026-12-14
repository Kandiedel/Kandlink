import { useEffect, useEffectEvent } from 'react';

import type { RefObject } from 'react';

export interface LedgerShortcuts {
  /** The element around the ledger; its body rows are the links, in order. */
  readonly ledger: RefObject<HTMLElement | null>;
  /** IDs of the links in the order of the rows. */
  readonly linkIds: readonly string[];
  /** The link selected with `j`/`k`, if any. */
  readonly selectedId: string | null;
  readonly onSelect: (linkId: string | null) => void;
  /** `/`: move the focus to the search field. */
  readonly onSearch: () => void;
  /** `n`: create a link; leave it out while creating is not possible. */
  readonly onNew: (() => void) | undefined;
  /** `c`: copy the short link of the focused or selected link. */
  readonly onCopy: (linkId: string) => void;
  /** `e`: edit the focused or selected link. */
  readonly onEdit: (linkId: string) => void;
  /** `?`: show the list of shortcuts. */
  readonly onHelp: () => void;
}

/** Keys of the dashboard, as shown in the help dialog. */
export const ledgerShortcutKeys = {
  search: '/',
  newLink: 'n',
  next: 'j',
  previous: 'k',
  copy: 'c',
  edit: 'e',
  help: '?',
} as const;

/** Typing into a field must never trigger a shortcut. */
function isTextEntry(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest('input, textarea, select') !== null)
  );
}

function closeOpenPopovers() {
  for (const popover of document.querySelectorAll<HTMLElement>(':popover-open')) {
    popover.hidePopover();
  }
}

/**
 * Single-key shortcuts for the list of links, in the style of mail clients: `j`/`k` move
 * through the rows, `c` and `e` act on the row that has the focus (or the selected one), `/`
 * jumps to the search, `n` creates a link and `?` lists them all. They are off while a text
 * field has the focus, while a dialog is open, and with Ctrl, Cmd or Alt, so they never
 * collide with typing or with the browser's own shortcuts.
 */
export function useLedgerShortcuts(shortcuts: LedgerShortcuts): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.isComposing ||
      isTextEntry(event.target) ||
      document.querySelector('dialog[open]') !== null
    ) {
      return;
    }
    const { ledger, linkIds, selectedId } = shortcuts;
    const rows = [...(ledger.current?.querySelectorAll<HTMLElement>('tbody tr') ?? [])];
    const focusedRow = document.activeElement?.closest<HTMLElement>('tbody tr') ?? null;
    const focusedIndex = focusedRow === null ? -1 : rows.indexOf(focusedRow);
    const selectedIndex = selectedId === null ? -1 : linkIds.indexOf(selectedId);
    const currentIndex = focusedIndex === -1 ? selectedIndex : focusedIndex;
    const currentId = linkIds[currentIndex];

    const run = (action: () => void) => {
      event.preventDefault();
      closeOpenPopovers();
      action();
    };
    const move = (step: 1 | -1) => {
      if (linkIds.length === 0) {
        return;
      }
      const next =
        currentIndex === -1
          ? step === 1
            ? 0
            : linkIds.length - 1
          : Math.min(Math.max(currentIndex + step, 0), linkIds.length - 1);
      shortcuts.onSelect(linkIds[next] ?? null);
      // The first link of a row is its code, which opens the link with Enter.
      rows[next]?.querySelector<HTMLElement>('a')?.focus();
    };

    switch (event.key) {
      case ledgerShortcutKeys.search: {
        run(shortcuts.onSearch);
        break;
      }
      case ledgerShortcutKeys.newLink: {
        const { onNew } = shortcuts;
        if (onNew !== undefined) {
          run(onNew);
        }
        break;
      }
      case ledgerShortcutKeys.next: {
        run(() => {
          move(1);
        });
        break;
      }
      case ledgerShortcutKeys.previous: {
        run(() => {
          move(-1);
        });
        break;
      }
      case ledgerShortcutKeys.copy: {
        if (currentId !== undefined) {
          run(() => {
            shortcuts.onCopy(currentId);
          });
        }
        break;
      }
      case ledgerShortcutKeys.edit: {
        if (currentId !== undefined) {
          run(() => {
            shortcuts.onEdit(currentId);
          });
        }
        break;
      }
      case ledgerShortcutKeys.help: {
        run(shortcuts.onHelp);
        break;
      }
      case 'Escape': {
        if (selectedId !== null) {
          shortcuts.onSelect(null);
        }
        break;
      }
      default:
    }
  });

  useEffect(() => {
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
