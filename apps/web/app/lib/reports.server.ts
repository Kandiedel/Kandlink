// The report rules of @kandlink/core stay on the server, like the link rules.
import type { AbuseReportStatus, FieldErrors } from '@kandlink/core';

export {
  abuseReportCategories,
  abuseReportDescriptionMaxLength,
  abuseReportPageSize,
  abuseReportStatuses,
  checkAbuseReport,
} from '@kandlink/core';

export type ReportField = 'link' | 'category' | 'description';

/** What the report form says about a field, by the error code of the domain. */
const fieldMessages = {
  'link.required': 'report.errors.linkRequired',
  'link.invalid': 'report.errors.linkInvalid',
  'category.required': 'report.errors.category',
  'description.tooLong': 'report.errors.descriptionTooLong',
} as const;

export type ReportErrorMessage = (typeof fieldMessages)[keyof typeof fieldMessages];
export type ReportFormErrors = Partial<Record<ReportField, ReportErrorMessage>>;

function isKnownCode(code: string): code is keyof typeof fieldMessages {
  return Object.hasOwn(fieldMessages, code);
}

/** One message per field; unknown codes are dropped rather than shown raw. */
export function reportFormErrors(fieldErrors: FieldErrors): ReportFormErrors {
  const errors: ReportFormErrors = {};
  for (const field of ['link', 'category', 'description'] as const) {
    const code = fieldErrors[field]?.find(isKnownCode);
    if (code !== undefined) {
      errors[field] = fieldMessages[code];
    }
  }
  return errors;
}

/** The status filter of the admin list; anything else shows the open reports. */
export function reportStatusOf(value: string | null): AbuseReportStatus {
  return value === 'resolved' ? 'resolved' : 'open';
}
