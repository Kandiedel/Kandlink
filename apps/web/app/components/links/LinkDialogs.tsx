import { Dialog, useToast } from '@kandlink/ui';
import { useEffect, useRef } from 'react';
import { useFetcher } from 'react-router';

import { useTranslator } from '../../lib/i18n.ts';
import formStyles from '../../routes/links.module.css';
import styles from './LinkDialogs.module.css';
import { CreateLinkFields, EditLinkFields, stayOnListField } from './LinkFormFields.tsx';
import { QrCode, QrDownloadLink } from './QrCode.tsx';
import { ledgerShortcutKeys } from './useLedgerShortcuts.ts';

import type { LinkView } from '../../lib/link-view.ts';
import type { action as createLinkAction } from '../../routes/link-new.tsx';
import type { action as editLinkAction } from '../../routes/link-edit.tsx';
import type { LinkFieldLimits } from './LinkFormFields.tsx';

/*
 * The dialogs of the dashboard. Each one is mounted only while it is open, so it starts
 * with a fresh form. Every dialog has a page of its own that works without JavaScript; the
 * forms post to the same actions as those pages. A new link continues on its page, just
 * like there, because copying it or getting its QR code usually comes next. An edit stays on
 * the list: the dialog closes and a toast confirms the save.
 */

interface DialogBaseProps {
  readonly onClose: () => void;
}

export interface CreateLinkDialogProps extends DialogBaseProps {
  readonly aliasPrefix: string;
  readonly limits: LinkFieldLimits;
}

/** Shortens a link without leaving the list; fallback: `/links/new`. */
export function CreateLinkDialog({ onClose, aliasPrefix, limits }: CreateLinkDialogProps) {
  const { t } = useTranslator();
  const fetcher = useFetcher<typeof createLinkAction>();
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('links.create.title')}
      closeLabel={t('links.dialog.close')}
    >
      <fetcher.Form method="post" action="/links/new" className={formStyles.form} noValidate>
        <CreateLinkFields
          aliasPrefix={aliasPrefix}
          limits={limits}
          result={fetcher.data}
          busy={fetcher.state !== 'idle'}
        />
      </fetcher.Form>
    </Dialog>
  );
}

export interface EditLinkDialogProps extends DialogBaseProps {
  readonly link: Pick<LinkView, 'id' | 'code' | 'targetUrl' | 'title' | 'expiresAt' | 'state'>;
  readonly limits: Omit<LinkFieldLimits, 'alias'>;
}

/** Changes a link from the list; fallback: `/links/:id/edit`. */
export function EditLinkDialog({ onClose, link, limits }: EditLinkDialogProps) {
  const { t } = useTranslator();
  const toast = useToast();
  const fetcher = useFetcher<typeof editLinkAction>();
  const result = fetcher.data;
  const saved = result !== undefined && 'saved' in result;
  const confirmedRef = useRef(false);
  useEffect(() => {
    if (saved && !confirmedRef.current) {
      confirmedRef.current = true;
      toast.show(t('links.page.saved'));
      onClose();
    }
  }, [saved, toast, t, onClose]);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('links.edit.title', { code: link.code })}
      description={t('links.edit.body')}
      closeLabel={t('links.dialog.close')}
    >
      <fetcher.Form
        method="post"
        action={`/links/${link.id}/edit`}
        className={formStyles.form}
        noValidate
      >
        <input type="hidden" name={stayOnListField} value="1" />
        <EditLinkFields
          link={link}
          // An expired link is stored as active; only a paused one is stored as disabled.
          status={link.state === 'disabled' ? 'disabled' : 'active'}
          limits={limits}
          result={result !== undefined && 'errors' in result ? result : undefined}
          busy={fetcher.state !== 'idle'}
        />
      </fetcher.Form>
    </Dialog>
  );
}

export interface QrCodeDialogProps extends DialogBaseProps {
  readonly link: Pick<LinkView, 'id' | 'shortText'>;
}

/** Shows the QR code of a link; fallback: the QR section on the link's page. */
export function QrCodeDialog({ onClose, link }: QrCodeDialogProps) {
  const { t } = useTranslator();
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('links.qr.title')}
      closeLabel={t('links.dialog.close')}
      footer={<QrDownloadLink linkId={link.id} />}
    >
      <QrCode link={link} />
    </Dialog>
  );
}

/** Lists the keyboard shortcuts of the dashboard. */
export function ShortcutsDialog({ onClose }: DialogBaseProps) {
  const { t } = useTranslator();
  const entries = [
    [ledgerShortcutKeys.search, t('links.shortcuts.search')],
    [ledgerShortcutKeys.newLink, t('links.shortcuts.newLink')],
    [ledgerShortcutKeys.next, t('links.shortcuts.next')],
    [ledgerShortcutKeys.previous, t('links.shortcuts.previous')],
    [t('links.shortcuts.enter'), t('links.shortcuts.open')],
    [ledgerShortcutKeys.copy, t('links.shortcuts.copy')],
    [ledgerShortcutKeys.edit, t('links.shortcuts.edit')],
    [t('links.shortcuts.escape'), t('links.shortcuts.close')],
    [ledgerShortcutKeys.help, t('links.shortcuts.help')],
  ] as const;
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={t('links.shortcuts.title')}
      description={t('links.shortcuts.body')}
      closeLabel={t('links.dialog.close')}
    >
      <dl className={styles.shortcuts}>
        {entries.map(([key, label]) => (
          <div key={key} className={styles.shortcut}>
            <dt>
              <kbd className={styles.key}>{key}</kbd>
            </dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
