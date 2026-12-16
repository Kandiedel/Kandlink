import { TextField } from '@kandlink/ui';

import { useTranslator } from '../../lib/i18n.ts';
import { fallbackTimeZone, toLocalDateTime } from '../../lib/local-time.ts';
import { useTimeZone } from '../../lib/time-zone.ts';

export interface ExpiryFieldProps {
  /** The current expiry (ISO 8601), to prefill the field when editing. */
  readonly current?: string | null;
  /** The value sent with a form that came back with errors; wins over `current`. */
  readonly submitted?: string | undefined;
  readonly error?: string | undefined;
  /** Leave the hint out of the field, because the form shows it once for several fields. */
  readonly hintBelow?: boolean;
}

/** What the expiry field says about leaving it empty and about the zone it is read in. */
export function useExpiryHint(): string {
  const { t } = useTranslator();
  const timeZone = useTimeZone() ?? fallbackTimeZone;
  return `${t('links.fields.expiresAtHint')} ${t('links.fields.timeZone', { timeZone })}`;
}

/**
 * The expiry of a link as a `datetime-local` field, read in the zone of the hidden
 * `timeZone` field. That is the browser's zone with JavaScript and UTC without it; the hint
 * names the zone either way. The field is re-created when the zone becomes known, so a
 * prefilled time is shown in the browser's zone.
 */
export function ExpiryField({
  current = null,
  submitted,
  error,
  hintBelow = false,
}: ExpiryFieldProps) {
  const { t } = useTranslator();
  const timeZone = useTimeZone() ?? fallbackTimeZone;
  const prefill =
    submitted ?? (current === null ? '' : toLocalDateTime(new Date(current), timeZone));
  return (
    <div>
      <TextField
        key={timeZone}
        type="datetime-local"
        name="expiresAt"
        label={t('links.fields.expiresAt')}
        hint={
          hintBelow
            ? undefined
            : `${t('links.fields.expiresAtHint')} ${t('links.fields.timeZone', { timeZone })}`
        }
        defaultValue={prefill}
        error={error}
      />
      <input type="hidden" name="timeZone" value={timeZone} />
    </div>
  );
}
