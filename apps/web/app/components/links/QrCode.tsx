import { ButtonLink } from '@kandlink/ui';

import { useTranslator } from '../../lib/i18n.ts';
import styles from './QrCode.module.css';

import type { LinkView } from '../../lib/link-view.ts';

export interface QrCodeProps {
  readonly link: Pick<LinkView, 'id' | 'shortText'>;
  /** Show the download link; a dialog shows it in its footer instead. */
  readonly withDownload?: boolean;
}

/** Address of a link's QR code; `download` asks the browser to save the file. */
export function qrCodeHref(linkId: string, download = false): string {
  return `/links/${linkId}/qr.svg${download ? '?download=1' : ''}`;
}

/**
 * The QR code of a short link on a white tile, which scanners need in both themes, with a
 * sentence on what it opens and, on pages, the download link. Works without JavaScript.
 */
export function QrCode({ link, withDownload = false }: QrCodeProps) {
  const { t } = useTranslator();
  return (
    <div className={styles.qr}>
      <img
        src={qrCodeHref(link.id)}
        alt={t('links.qr.alt', { short: link.shortText })}
        width="240"
        height="240"
        className={styles.image}
      />
      <div className={styles.text}>
        <p className={styles.body}>{t('links.qr.body', { short: link.shortText })}</p>
        {withDownload ? <QrDownloadLink linkId={link.id} /> : null}
      </div>
    </div>
  );
}

/** Saves the QR code as an SVG file, which prints sharply at any size. */
export function QrDownloadLink({ linkId }: { readonly linkId: string }) {
  const { t } = useTranslator();
  return (
    <ButtonLink href={qrCodeHref(linkId, true)} variant="secondary" download>
      {t('links.qr.download')}
    </ButtonLink>
  );
}
