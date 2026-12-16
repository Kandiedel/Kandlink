import { useEffect, useSyncExternalStore } from 'react';
import { useRouteLoaderData } from 'react-router';

import { isTimeZone } from './local-time.ts';

import type { loader } from '../root.tsx';

/** The cookie that tells the server the browser's zone, so it can render times in it. */
export const timeZoneCookieName = 'tz';

function subscribe(): () => void {
  // The zone of a page does not change while it is open.
  return () => undefined;
}

function browserTimeZone(): string | null {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isTimeZone(zone) ? zone : null;
}

/**
 * The browser's IANA time zone. The server and the first render in the browser use the zone
 * that an earlier visit left in a cookie, so times are right in the first paint and do not
 * jump when the page becomes interactive. Without that cookie (a first visit) and without
 * JavaScript it is `null`, and pages show and read times in UTC.
 */
export function useTimeZone(): string | null {
  const remembered = useRouteLoaderData<typeof loader>('root')?.timeZone ?? null;
  return useSyncExternalStore(subscribe, browserTimeZone, () => remembered);
}

/** Leaves the browser's zone in a cookie for the next request; call once, in the root. */
export function useRememberTimeZone(): void {
  const remembered = useRouteLoaderData<typeof loader>('root')?.timeZone ?? null;
  useEffect(() => {
    const zone = browserTimeZone();
    if (zone !== null && zone !== remembered) {
      const secure = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `${timeZoneCookieName}=${encodeURIComponent(zone)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    }
  }, [remembered]);
}
