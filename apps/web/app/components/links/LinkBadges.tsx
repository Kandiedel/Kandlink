import { Badge } from '@kandlink/ui';

import { useTranslator } from '../../lib/i18n.ts';

import type { LinkView } from '../../lib/link-view.ts';

export interface LinkBadgesProps {
  readonly link: Pick<LinkView, 'state' | 'isAlias'>;
  /** Also show "Active"; lists leave it out, since it is the normal case. */
  readonly showActive?: boolean;
}

/** The state of a link and whether its code is a custom alias, as text plus shape. */
export function LinkBadges({ link, showActive = false }: LinkBadgesProps) {
  const { t } = useTranslator();
  return (
    <>
      {link.state === 'active' && !showActive ? null : (
        <Badge status={link.state}>{t(`links.states.${link.state}`)}</Badge>
      )}
      {link.isAlias ? <Badge status="alias">{t('links.states.alias')}</Badge> : null}
    </>
  );
}
