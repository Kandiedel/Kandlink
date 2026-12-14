import { Button } from '@kandlink/ui';

import { useHydrated } from '../../lib/hydrated.ts';
import { useTranslator } from '../../lib/i18n.ts';
import { useCopyLink } from './useCopyLink.ts';

import type { LinkView } from '../../lib/link-view.ts';

export interface CopyButtonProps {
  readonly link: Pick<LinkView, 'shortUrl' | 'shortText'>;
}

/**
 * Copies the short link. Needs JavaScript, so it only appears after hydration; without it
 * the short link itself can be copied from the page or the browser's context menu.
 */
export function CopyButton({ link }: CopyButtonProps) {
  const { t } = useTranslator();
  const hydrated = useHydrated();
  const copy = useCopyLink();
  if (!hydrated) {
    return null;
  }
  return (
    <Button
      type="button"
      variant="secondary"
      aria-label={t('links.copy.label')}
      onClick={() => {
        copy(link);
      }}
    >
      {t('links.copy.button')}
    </Button>
  );
}
