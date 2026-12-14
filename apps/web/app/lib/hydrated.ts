import { useSyncExternalStore } from 'react';

function subscribe(): () => void {
  return () => undefined;
}

/**
 * `false` in the server render and during hydration, `true` afterwards. Controls that need
 * JavaScript (copy, dialogs, shortcuts) only appear once it is `true`, so a page without
 * JavaScript never shows a button that does nothing.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
