import { Button, Dialog, TextField, useToast } from '@kandlink/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { useFetcher } from 'react-router';

import { useTranslator } from '../../lib/i18n.ts';
import { linkErrorMessages } from '../../lib/link-messages.ts';
import formStyles from '../../routes/links.module.css';
import { CsrfField } from '../CsrfField.tsx';
import { CreateLinkFields, EditLinkFields, stayOnListField } from './LinkFormFields.tsx';
import { QrCode, QrDownloadLink } from './QrCode.tsx';

import type { LinkView } from '../../lib/link-view.ts';
import type { action as createLinkAction } from '../../routes/link-new.tsx';
import type { action as deleteLinkAction } from '../../routes/link-delete.tsx';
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
  // The buttons sit in the footer of the dialog, outside the form, so they name it.
  const formId = useId();
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('links.create.title')}
      closeLabel={t('links.dialog.close')}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('links.dialog.cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            busy={fetcher.state !== 'idle'}
            busyLabel={t('links.create.busy')}
          >
            {t('links.create.submit')}
          </Button>
        </>
      }
    >
      <fetcher.Form
        id={formId}
        method="post"
        action="/links/new"
        className={formStyles.form}
        noValidate
      >
        <CreateLinkFields aliasPrefix={aliasPrefix} limits={limits} result={fetcher.data} />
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

export interface DeleteLinkDialogProps extends DialogBaseProps {
  readonly link: Pick<LinkView, 'id' | 'code' | 'shortText'> & { readonly clicks: number };
}

/**
 * Asks for the code of the link before it is deleted for good; fallback: `/links/:id/delete`.
 * The button stays off until the code is typed exactly (the server checks it again).
 */
export function DeleteLinkDialog({ onClose, link }: DeleteLinkDialogProps) {
  const { t } = useTranslator();
  const fetcher = useFetcher<typeof deleteLinkAction>();
  const formId = useId();
  const [typed, setTyped] = useState('');
  const submittedRef = useRef(false);
  const busy = fetcher.state !== 'idle';
  // A deleted link ends on the list (the action redirects there), so a quiet fetcher that
  // got no answer with an error means it worked.
  useEffect(() => {
    if (busy) {
      submittedRef.current = true;
    } else if (submittedRef.current && fetcher.data === undefined) {
      onClose();
    }
  }, [busy, fetcher.data, onClose]);
  const error = fetcher.data?.error;
  return (
    <Dialog
      open
      onClose={onClose}
      role="alertdialog"
      // Nothing is lost by closing it, so a click outside works like Cancel.
      closeOnBackdrop
      size="sm"
      title={t('links.deleteDialog.title')}
      description={
        <>
          <code>{link.shortText}</code> {t('links.deleteDialog.body', { count: link.clicks })}
        </>
      }
      closeLabel={t('links.dialog.close')}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('links.dialog.cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="destructive"
            disabled={typed.trim() !== link.code}
            busy={busy}
            busyLabel={t('links.delete.busy')}
          >
            {t('links.deleteDialog.submit')}
          </Button>
        </>
      }
    >
      <fetcher.Form
        id={formId}
        method="post"
        action={`/links/${link.id}/delete`}
        className={formStyles.form}
        noValidate
      >
        <CsrfField />
        <TextField
          type="text"
          name="confirm"
          label={t('links.deleteDialog.confirmLabel')}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          error={error === undefined ? undefined : t(linkErrorMessages[error])}
        />
      </fetcher.Form>
    </Dialog>
  );
}
