import { useToast } from '@kandlink/ui';
import { useCallback } from 'react';

import { useTranslator } from '../../lib/i18n.ts';

import type { LinkView } from '../../lib/link-view.ts';

/**
 * Copies a short link to the clipboard and confirms it with a toast. When the browser refuses
 * (no permission, no secure context), the toast says so instead of failing silently.
 */
export function useCopyLink(): (link: Pick<LinkView, 'shortUrl' | 'shortText'>) => void {
  const { t } = useTranslator();
  const toast = useToast();
  return useCallback(
    (link) => {
      navigator.clipboard.writeText(link.shortUrl).then(
        () => {
          toast.show(t('links.copy.done', { short: link.shortText }));
        },
        () => {
          toast.show(t('links.copy.failed'), { tone: 'error' });
        },
      );
    },
    [t, toast],
  );
}
