import { Button } from '@kandlink/ui';
import { Form, useNavigation } from 'react-router';

import { useTranslator } from '../lib/i18n.ts';
import { CsrfField } from './CsrfField.tsx';
import styles from './VerificationNotice.module.css';

export interface VerificationNoticeProps {
  /** The account's unconfirmed address. */
  readonly email: string;
  /** A new link was just requested. */
  readonly sent: boolean;
}

/** Asks to confirm the address and offers a new link; works without JavaScript. */
export function VerificationNotice({ email, sent }: VerificationNoticeProps) {
  const { t } = useTranslator();
  const busy = useNavigation().formAction === '/verify-email/resend';
  return (
    <section className={styles.notice} aria-labelledby="verification-title">
      <h2 id="verification-title" className={styles.title}>
        {t('home.verification.title')}
      </h2>
      <p className={styles.body}>{t('home.verification.body', { email })}</p>
      {sent ? (
        <p role="status" className={styles.sent}>
          {t('home.verification.sent')}
        </p>
      ) : null}
      <Form method="post" action="/verify-email/resend" className={styles.form}>
        <CsrfField />
        <Button
          type="submit"
          variant="secondary"
          busy={busy}
          busyLabel={t('home.verification.busy')}
        >
          {t('home.verification.resend')}
        </Button>
      </Form>
    </section>
  );
}
