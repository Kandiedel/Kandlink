import { Button, cx } from '@kandlink/ui';
import { Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { isDomainError, requireAdmin } from '../lib/admin.server.ts';
import { siteConfig } from '../lib/config.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { logger } from '../lib/logger.server.ts';
import { requestError } from '../lib/request-error.server.ts';
import { requireAuthServices } from '../lib/session.server.ts';
import styles from './links.module.css';

import type { Route } from './+types/admin-domain-remove';

/** Unknown and malformed IDs end on the not-found page. */
function notFound(request: Request, error: unknown): unknown {
  return isDomainError(error) && error.code === 'not_found' ? requestError(request, 404) : error;
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const admin = requireAdmin(request, context);
  const services = requireAuthServices(request, context);
  try {
    const entry = await services.domains.get(admin, params.id);
    return { brandName: siteConfig.brand.name, username: admin.username, domain: entry.domain };
  } catch (error) {
    throw notFound(request, error);
  }
}

/**
 * Takes a domain off the list. New links to it are allowed at once; existing ones work again
 * once the redirect service has read the list, within a minute.
 */
export async function action({ request, context, params }: Route.ActionArgs) {
  const admin = requireAdmin(request, context);
  const services = requireAuthServices(request, context);
  try {
    const removed = await services.domains.remove(admin, params.id);
    logger.info({ adminId: admin.id, domain: removed.domain }, 'Domain unblocked');
  } catch (error) {
    throw notFound(request, error);
  }
  return redirect('/admin/domains?done=removed', 303);
}

/** The confirmation without JavaScript; the list asks in a dialog instead. */
export default function RemoveDomain({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="account"
      pageTitle={t('admin.domains.remove.title', { domain: loaderData.domain })}
    >
      <div className={styles.page}>
        <Link to="/admin/domains" className={cx(styles.navLink, 'text-action')}>
          {t('admin.domains.remove.cancel')}
        </Link>
        <h1 className={styles.title}>
          {t('admin.domains.remove.title', { domain: loaderData.domain })}
        </h1>
        <p className={styles.body}>{t('admin.domains.remove.body')}</p>
        <Form method="post" className={styles.form}>
          <CsrfField />
          <Button
            type="submit"
            variant="destructive"
            busy={busy}
            busyLabel={t('admin.domains.remove.busy')}
          >
            {t('admin.domains.remove.submit')}
          </Button>
        </Form>
      </div>
    </AppShell>
  );
}
