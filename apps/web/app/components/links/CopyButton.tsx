import { Button } from '@kandlink/ui';

import { useHydrated } from '../../lib/hydrated.ts';
import { useTranslator } from '../../lib/i18n.ts';
import styles from './CopyButton.module.css';
import { useCopyLink } from './useCopyLink.ts';

import type { LinkView } from '../../lib/link-view.ts';

export interface CopyButtonProps {
  readonly link: Pick<LinkView, 'shortUrl' | 'shortText'>;
  readonly variant?: 'primary' | 'secondary';
}

/**
 * Copies the short link. It is in the server's HTML, so it is there from the first paint, but
 * only works once the page is interactive; without JavaScript it is hidden (the short link
 * itself can be copied from the page or the browser's context menu).
 */
export function CopyButton({ link, variant = 'secondary' }: CopyButtonProps) {
  const { t } = useTranslator();
  const copy = useCopyLink();
  const hydrated = useHydrated();
  return (
    <Button
      type="button"
      variant={variant}
      className={styles.button}
      // In the HTML from the first paint, but it only works once React has taken over: until
      // then it is announced (and treated by tests) as unavailable.
      aria-disabled={hydrated ? undefined : true}
      aria-label={t('links.copy.label')}
      onClick={() => {
        if (hydrated) {
          copy(link);
        }
      }}
    >
      {t('links.copy.button')}
    </Button>
  );
}
