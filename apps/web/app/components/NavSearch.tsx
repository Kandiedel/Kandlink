import { cx } from '@kandlink/ui';
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { Form, useLocation, useNavigate, useSearchParams } from 'react-router';

import { useHydrated } from '../lib/hydrated.ts';
import { useTranslator } from '../lib/i18n.ts';
import { linkListHref } from '../lib/link-list.ts';
import { isTextEntry } from './links/useLedgerShortcuts.ts';
import styles from './NavSearch.module.css';

import type { ChangeEvent } from 'react';

/** The key that focuses the search (see `useLedgerShortcuts`); shown at the end of the field. */
export const searchShortcutKey = '/';

/** Wait after the last keystroke before the list updates, so typing stays smooth. */
const searchDelayMs = 300;

/** A pasted address is not a search term: the server sends it on to the new-link form. */
function looksLikeUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

/**
 * The search of the navigation, for the links and for pasting an address to shorten: a term
 * filters the list on the start page, an address (`http://` or `https://`) opens the new-link
 * form with it. A plain form with GET, so it works without JavaScript. On the start page the
 * list updates while typing; everywhere else a search is sent with Enter.
 *
 * The field is controlled so it keeps what the user types; a new search from the URL replaces
 * it only while the field is not focused. Every live update replaces the history entry, so
 * Back skips keystrokes. Filter and sort of the list stay as they are.
 */
export function NavSearch({ className }: { readonly className?: string | undefined }) {
  const { t } = useTranslator();
  const inputId = useId();
  const hydrated = useHydrated();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const onList = pathname === '/';
  const current = onList ? (params.get('q') ?? '') : '';
  const status = onList ? (params.get('status') ?? 'all') : 'all';
  const sort = onList ? (params.get('sort') ?? 'newest') : 'newest';

  const [value, setValue] = useState(current);
  const [synced, setSynced] = useState(current);
  const [focused, setFocused] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  if (current !== synced) {
    setSynced(current);
    if (!focused) {
      setValue(current);
    }
  }
  useEffect(
    () => () => {
      clearTimeout(timerRef.current);
    },
    [],
  );
  // The list has its own shortcuts (`useLedgerShortcuts`); on the other pages `/` only jumps
  // to the search, so the key shown in the field works everywhere.
  const inputRef = useRef<HTMLInputElement>(null);
  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      onList ||
      event.key !== searchShortcutKey ||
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
    event.preventDefault();
    inputRef.current?.focus();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      onShortcut(event);
    };
    document.addEventListener('keydown', listener);
    return () => {
      document.removeEventListener('keydown', listener);
    };
  }, []);

  const hrefFor = (search: string) => linkListHref({ search, state: status, sort });

  return (
    <search className={cx(styles.root, className)}>
      <Form
        method="get"
        action="/"
        className={styles.form}
        onSubmit={(event) => {
          clearTimeout(timerRef.current);
          event.preventDefault();
          void navigate(hrefFor(value.trim()), { preventScrollReset: true });
        }}
      >
        <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.5" />
          <path d="m12.6 12.6 4.4 4.4" />
        </svg>
        <label className="visually-hidden" htmlFor={inputId}>
          {t('nav.searchLabel')}
        </label>
        <input
          id={inputId}
          ref={inputRef}
          type="search"
          name="q"
          className={styles.input}
          placeholder={t('nav.searchPlaceholder')}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          aria-keyshortcuts={hydrated ? searchShortcutKey : undefined}
          value={value}
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            const next = event.currentTarget.value;
            setValue(next);
            clearTimeout(timerRef.current);
            if (!onList || looksLikeUrl(next)) {
              return;
            }
            timerRef.current = setTimeout(() => {
              void navigate(hrefFor(next.trim()), { replace: true, preventScrollReset: true });
            }, searchDelayMs);
          }}
          onFocus={() => {
            setFocused(true);
          }}
          onBlur={() => {
            setFocused(false);
          }}
        />
        {status === 'all' ? null : <input type="hidden" name="status" value={status} />}
        {sort === 'newest' ? null : <input type="hidden" name="sort" value={sort} />}
        {hydrated ? (
          <kbd className={styles.key} aria-hidden="true">
            {searchShortcutKey}
          </kbd>
        ) : null}
      </Form>
    </search>
  );
}
