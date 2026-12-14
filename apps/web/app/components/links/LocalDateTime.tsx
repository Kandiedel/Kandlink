import { useTranslator } from '../../lib/i18n.ts';
import { fallbackTimeZone } from '../../lib/local-time.ts';
import { useTimeZone } from '../../lib/time-zone.ts';

export interface LocalDateTimeProps {
  /** An ISO 8601 instant. */
  readonly value: string;
}

/**
 * A date and time in the visitor's language and time zone. The server and pages without
 * JavaScript show UTC and say so; the browser switches to its own zone after hydration.
 */
export function LocalDateTime({ value }: LocalDateTimeProps) {
  const { formatDate } = useTranslator();
  const timeZone = useTimeZone();
  const text = formatDate(new Date(value), {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: timeZone ?? fallbackTimeZone,
  });
  return <time dateTime={value}>{timeZone === null ? `${text} ${fallbackTimeZone}` : text}</time>;
}
