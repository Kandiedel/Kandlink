// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Menu, MenuItem, MenuLinkItem } from '../src/components/menu/Menu.tsx';

// happy-dom has no Popover API; the browser provides it (Baseline since 2024).
const hidePopover = vi.fn();

beforeEach(() => {
  hidePopover.mockClear();
  Object.defineProperty(HTMLElement.prototype, 'hidePopover', {
    configurable: true,
    value: hidePopover,
  });
});

afterEach(cleanup);

function renderMenu(onCopy = vi.fn()) {
  render(
    <Menu label="Actions for k7xQp2m">
      <MenuItem type="button" shortcut="c" onClick={onCopy}>
        Copy
      </MenuItem>
      <MenuLinkItem href="/links/k7xQp2m/edit" shortcut="e">
        Edit
      </MenuLinkItem>
      <MenuItem type="button" disabled>
        Disable
      </MenuItem>
      <MenuItem type="submit" tone="destructive">
        Delete
      </MenuItem>
    </Menu>,
  );
  return onCopy;
}

describe('Menu', () => {
  it('connects the trigger to its popover without JavaScript', () => {
    renderMenu();
    const trigger = screen.getByRole('button', { name: 'Actions for k7xQp2m' });
    const panel = screen.getByRole('group', { name: 'Actions for k7xQp2m', hidden: true });
    expect(trigger.getAttribute('type')).toBe('button');
    expect(trigger.getAttribute('popovertarget')).toBe(panel.id);
    expect(panel.getAttribute('popover')).toBe('auto');
  });

  it('shows shortcuts as hints and exposes them as aria-keyshortcuts', () => {
    renderMenu();
    const copy = screen.getByRole('button', { name: 'Copy', hidden: true });
    expect(copy.getAttribute('aria-keyshortcuts')).toBe('c');
    expect(copy.querySelector('kbd')?.getAttribute('aria-hidden')).toBe('true');
    const edit = screen.getByRole('link', { name: 'Edit', hidden: true });
    expect(edit.getAttribute('href')).toBe('/links/k7xQp2m/edit');
  });

  it('runs the action and then closes the popover', () => {
    const onCopy = renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Copy', hidden: true }));
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(hidePopover).toHaveBeenCalledTimes(1);
  });

  it('moves focus with the arrow keys and skips disabled items', () => {
    renderMenu();
    const panel = screen.getByRole('group', { hidden: true });
    const copy = screen.getByRole('button', { name: 'Copy', hidden: true });
    const edit = screen.getByRole('link', { name: 'Edit', hidden: true });
    const remove = screen.getByRole('button', { name: 'Delete', hidden: true });

    copy.focus();
    fireEvent.keyDown(panel, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(edit);
    fireEvent.keyDown(panel, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(remove);
    fireEvent.keyDown(panel, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(copy);
    fireEvent.keyDown(panel, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(remove);
    fireEvent.keyDown(panel, { key: 'Home' });
    expect(document.activeElement).toBe(copy);
  });

  it('separates destructive items', () => {
    renderMenu();
    const remove = screen.getByRole('button', { name: 'Delete', hidden: true });
    expect(remove.className).toContain('destructive');
    expect(remove.closest('li')?.className).toContain('separated');
  });
});
