import { useSyncExternalStore } from 'react';

import { isTimeZone } from './local-time.ts';

function subscribe(): () => void {
  // The zone of a page does not change while it is open.
  return () => undefined;
}

function browserTimeZone(): string | null {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isTimeZone(zone) ? zone : null;
}

function serverTimeZone(): null {
  return null;
}

/**
 * The browser's IANA time zone, or `null` on the server and during hydration, so the first
 * render in the browser matches the server's HTML. Without JavaScript it stays `null`, and
 * pages show and read times in UTC.
 */
export function useTimeZone(): string | null {
  return useSyncExternalStore(subscribe, browserTimeZone, serverTimeZone);
}
