import { useSyncExternalStore } from 'react';

import type { LinkProps } from '../src/index.ts';

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
  };
}

/** Current query string; re-renders on `PreviewLink` navigation and back/forward. */
export function useSearch(): string {
  return useSyncExternalStore(subscribe, () => window.location.search);
}

/** Query string `search` with `key` set to `value`, keeping the other preview parameters. */
export function withParam(search: string, key: string, value: string): string {
  const params = new URLSearchParams(search);
  params.set(key, value);
  return `?${params.toString()}`;
}

/**
 * Stand-in for a router link, passed as `linkComponent`. It navigates on the client and keeps
 * the scroll position, as the app's router link will (for example React Router's
 * `<Link preventScrollReset>`). Clicks with a modifier key or a target fall back to the browser.
 */
export function PreviewLink({ href, children, onClick, ...props }: LinkProps) {
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          (props.target !== undefined && props.target !== '_self')
        ) {
          return;
        }
        event.preventDefault();
        window.history.pushState(null, '', href);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }}
    >
      {children}
    </a>
  );
}
