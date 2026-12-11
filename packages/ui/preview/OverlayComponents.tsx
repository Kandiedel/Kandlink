import { useEffect, useRef, useState } from 'react';

import {
  AliasField,
  Button,
  ConfirmDialog,
  Dialog,
  Menu,
  MenuItem,
  MenuLinkItem,
  TabBar,
  TextField,
  TicketNav,
  useToast,
  Wordmark,
} from '../src/index.ts';
import { PreviewLink, useSearch, withParam } from './PreviewLink.tsx';
import styles from './preview.module.css';

/** Row actions for the ledger: menu, toast and the type-to-confirm delete dialog. */
export function LinkActions({ code }: { readonly code: string }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Menu label={`Actions for ${code}`}>
        <MenuItem
          type="button"
          shortcut="c"
          onClick={() => {
            toast.show(`${__SHORT_HOST__}/${code} copied`);
          }}
        >
          Copy
        </MenuItem>
        <MenuLinkItem href={`?qr=${code}`} shortcut="q">
          QR code
        </MenuLinkItem>
        <MenuLinkItem href={`?edit=${code}`} shortcut="e">
          Edit
        </MenuLinkItem>
        <MenuItem type="button" disabled>
          Disable
        </MenuItem>
        <MenuItem
          type="button"
          tone="destructive"
          onClick={() => {
            setConfirming(true);
          }}
        >
          Delete…
        </MenuItem>
      </Menu>
      <ConfirmDialog
        open={confirming}
        onClose={() => {
          setConfirming(false);
        }}
        onConfirm={() => {
          setConfirming(false);
          toast.show(`${code} deleted`);
        }}
        title="Delete link?"
        description={
          <>
            <code>
              {__SHORT_HOST__}/{code}
            </code>{' '}
            and all recorded clicks are deleted permanently.
          </>
        }
        confirmValue={code}
        inputLabel="Type the code to confirm"
        confirmLabel="Delete permanently"
        cancelLabel="Cancel"
        closeLabel="Close"
      />
    </>
  );
}

/** Stand-in for the app's search field in the nav strip (docs/design.md, Navigation). */
function NavSearch() {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  // "/" focuses the field, except while typing in another text field (docs/design.md, shortcuts).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest('input, textarea, select') !== null)
      ) {
        return;
      }
      const field = inputRef.current;
      if (field === null) {
        return;
      }
      // The field only exists from lg; below it the strip is hidden.
      if (field.offsetParent === null) {
        return;
      }
      event.preventDefault();
      field.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <form
      role="search"
      className={styles.navSearch}
      onSubmit={(event) => {
        event.preventDefault();
        const query = new FormData(event.currentTarget).get('q');
        if (typeof query === 'string' && query.trim() !== '') {
          toast.show(`Searching for ${query.trim()}`);
        }
      }}
    >
      <svg className={styles.navSearchIcon} viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.5" />
        <path d="m12.6 12.6 4.4 4.4" />
      </svg>
      <label htmlFor="nav-search" className="visually-hidden">
        Search links or paste a URL
      </label>
      <input
        ref={inputRef}
        id="nav-search"
        type="search"
        name="q"
        placeholder="Search links or paste a URL"
        autoComplete="off"
        aria-keyshortcuts="/"
        className={styles.navSearchInput}
      />
      <kbd className={styles.navSearchKey} aria-hidden="true">
        /
      </kbd>
    </form>
  );
}

const navItems = [
  { id: 'links', label: 'Links', count: '128' },
  { id: 'stats', label: 'Statistics' },
  { id: 'keys', label: 'API keys' },
  { id: 'settings', label: 'Settings' },
];

const tabItems = [
  { id: 'links', label: 'Links' },
  { id: 'stats', label: 'Statistics' },
  { id: 'keys', label: 'Keys' },
  { id: 'account', label: 'Account' },
];

export function OverlayComponents() {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  // The nav links switch a query parameter instead of jumping to an anchor, like the range switch.
  const search = useSearch();
  const section = new URLSearchParams(search).get('section') ?? 'links';
  const toNavItem = (item: (typeof navItems | typeof tabItems)[number]) => ({
    ...item,
    href: withParam(search, 'section', item.id),
    current: item.id === section,
  });
  return (
    <>
      <section className={styles.section} aria-labelledby="overlays">
        <h2 id="overlays">Menu, dialog and toast</h2>
        <div className={styles.buttons}>
          <LinkActions code="launch-day" />
          <Button
            type="button"
            onClick={() => {
              setCreating(true);
            }}
          >
            New link
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              toast.show('Copied');
            }}
          >
            Show toast
          </Button>
        </div>
        <Dialog
          open={creating}
          onClose={() => {
            setCreating(false);
          }}
          title="New link"
          closeLabel="Close"
          footer={
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setCreating(false);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" form="new-link">
                Create link
              </Button>
            </>
          }
        >
          <form
            id="new-link"
            className={styles.fields}
            onSubmit={(event) => {
              event.preventDefault();
              setCreating(false);
              toast.show('Link created');
            }}
          >
            <TextField
              label="Target URL"
              type="url"
              name="url"
              inputMode="url"
              autoComplete="off"
              required
            />
            <AliasField label="Alias (optional)" name="code" prefix={`${__SHORT_HOST__}/`} />
          </form>
        </Dialog>
      </section>

      <section className={styles.section} aria-labelledby="nav">
        <h2 id="nav">Navigation</h2>
        <p className={styles.muted}>
          From 1024 px the ticket stub strip, below it the tab bar fixed to the bottom of this page.
        </p>
        <TicketNav
          label="App"
          items={navItems.map(toNavItem)}
          linkComponent={PreviewLink}
          brand={
            <PreviewLink
              href={withParam(search, 'section', 'links')}
              aria-label={__BRAND_NAME__}
              className={styles.brandLink}
            >
              <Wordmark name={__BRAND_NAME__} size={22} />
            </PreviewLink>
          }
          search={<NavSearch />}
          account={<code className={styles.muted}>finn</code>}
        />
        <TabBar label="App" items={tabItems.map(toNavItem)} linkComponent={PreviewLink} />
      </section>
    </>
  );
}
