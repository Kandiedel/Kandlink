// The blocklist rules of @kandlink/core stay on the server, like the link rules.
import { blockedDomainReasons } from '@kandlink/core';

import type { FieldErrors, LinkBlockReason } from '@kandlink/core';

export {
  blockedDomainMaxEntries,
  blockedDomainNoteMaxLength,
  blockedDomainReasons,
  hostnameOf,
  normalizeDomainSearch,
} from '@kandlink/core';

export type DomainField = 'domain' | 'reason' | 'note';

/** What the form says about a field, by the error code of the domain. */
const fieldMessages = {
  'domain.required': 'admin.domains.errors.domainRequired',
  'domain.invalid': 'admin.domains.errors.domainInvalid',
  'domain.ownDomain': 'admin.domains.errors.ownDomain',
  'domain.exists': 'admin.domains.errors.exists',
  'domain.limit': 'admin.domains.errors.limit',
  'reason.required': 'admin.domains.errors.reason',
  'note.tooLong': 'admin.domains.errors.noteTooLong',
} as const;

export type DomainErrorMessage = (typeof fieldMessages)[keyof typeof fieldMessages];
export type DomainFormErrors = Partial<Record<DomainField, DomainErrorMessage>>;

function isKnownCode(code: string): code is keyof typeof fieldMessages {
  return Object.hasOwn(fieldMessages, code);
}

/** One message per field; unknown codes are dropped rather than shown raw. */
export function domainFormErrors(fieldErrors: FieldErrors): DomainFormErrors {
  const errors: DomainFormErrors = {};
  for (const field of ['domain', 'reason', 'note'] as const) {
    const code = fieldErrors[field]?.find(isKnownCode);
    if (code !== undefined) {
      errors[field] = fieldMessages[code];
    }
  }
  return errors;
}

export function isBlockReason(value: string): value is LinkBlockReason {
  return blockedDomainReasons.some((reason) => reason === value);
}
