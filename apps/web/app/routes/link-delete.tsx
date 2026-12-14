import { Button, cx, TextField } from '@kandlink/ui';
import { data, Form, Link, redirect, useNavigation } from 'react-router';

import { AppShell } from '../components/AppShell.tsx';
import { CsrfField } from '../components/CsrfField.tsx';
import { siteConfig } from '../lib/config.server.ts';
import { formValue } from '../lib/forms.server.ts';
import { useTranslator } from '../lib/i18n.ts';
import { linkErrorMessages } from '../lib/link-messages.ts';
import { linkErrorResponse, toLinkView } from '../lib/links.server.ts';
import { logger } from '../lib/logger.server.ts';
import { requireAuthServices, requireUser } from '../lib/session.server.ts';
import styles from './links.module.css';

import type { Route } from './+types/link-delete';

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  try {
    const link = await services.links.get(user, params.id);
    return { brandName: siteConfig.brand.name, username: user.username, link: toLinkView(link) };
  } catch (error) {
    throw linkErrorResponse(request, error);
  }
}

/**
 * Deletes a link once its code was typed exactly. The code is retired for good, and the
 * clicks go with the link. Links of other users and unknown IDs both end on the not-found
 * page.
 */
export async function action({ request, context, params }: Route.ActionArgs) {
  const user = requireUser(request, context);
  const services = requireAuthServices(request, context);
  const form = await request.formData();
  const confirm = formValue(form, 'confirm') ?? '';
  try {
    const link = await services.links.get(user, params.id);
    if (confirm.trim() !== link.code) {
      return data({ error: 'confirm.mismatch' as const }, { status: 400 });
    }
    await services.links.delete(user, link.id);
    logger.info({ userId: user.id, linkId: link.id }, 'Link deleted');
  } catch (error) {
    throw linkErrorResponse(request, error);
  }
  return redirect('/?deleted=1', { status: 303 });
}

export default function DeleteLink({ loaderData, actionData }: Route.ComponentProps) {
  const { t } = useTranslator();
  const busy = useNavigation().state === 'submitting';
  const { link } = loaderData;
  return (
    <AppShell
      brandName={loaderData.brandName}
      username={loaderData.username}
      section="links"
      pageTitle={t('links.delete.title', { code: link.code })}
    >
      <div className={styles.page}>
        <Link to={`/links/${link.id}`} className={cx(styles.navLink, 'text-action')}>
          {t('links.delete.cancel')}
        </Link>
        <h1 className={styles.title}>
          {t('links.delete.heading')} <span className={styles.code}>{link.shortText}</span>
        </h1>
        <p className={styles.body}>{t('links.delete.body')}</p>
        <Form method="post" className={styles.form} noValidate>
          <CsrfField />
          <TextField
            type="text"
            name="confirm"
            label={t('links.delete.confirmLabel', { code: link.code })}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            error={actionData === undefined ? undefined : t(linkErrorMessages[actionData.error])}
          />
          <Button
            type="submit"
            variant="destructive"
            busy={busy}
            busyLabel={t('links.delete.busy')}
          >
            {t('links.delete.submit')}
          </Button>
        </Form>
      </div>
    </AppShell>
  );
}
