import type { KeyboardEvent } from 'react';

/** Whether the option list of the select is open (browsers without `:open` say no). */
function isOpen(select: HTMLSelectElement): boolean {
  try {
    return select.matches(':open');
  } catch {
    return false;
  }
}

/**
 * Keyboard handling for a select whose option list can take focus (customizable selects):
 * opening it with Enter or Space puts the focus on the first option, and Tab and Shift+Tab then
 * move from option to option instead of leaving the list. Other browsers keep their own list.
 */
export function onSelectKeyDown(event: KeyboardEvent<HTMLSelectElement>): void {
  const select = event.currentTarget;
  if (isOpen(select)) {
    if (event.key === 'Tab') {
      const options = [...select.options];
      const current = options.findIndex((option) => option === document.activeElement);
      const step = event.shiftKey ? -1 : 1;
      const next = (current + step + options.length) % options.length;
      event.preventDefault();
      options[next]?.focus();
    }
    return;
  }
  if (event.key === 'Enter' || event.key === ' ') {
    requestAnimationFrame(() => {
      if (isOpen(select) && document.activeElement === select) {
        select.options[0]?.focus();
      }
    });
  }
}
