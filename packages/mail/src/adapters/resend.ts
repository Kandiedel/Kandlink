import { MailDeliveryError } from '@kandlink/core';
import { Resend } from 'resend';

import type { Mailer, OutgoingMail } from '@kandlink/core';
import type { CreateEmailOptions, CreateEmailRequestOptions, CreateEmailResponse } from 'resend';

/** The SDK call this adapter uses; replaceable in tests. */
export type SendEmail = (
  payload: CreateEmailOptions,
  options: CreateEmailRequestOptions,
) => Promise<CreateEmailResponse>;

export interface ResendMailerOptions {
  readonly apiKey: string;
  /** `"Name" <address>`, see `formatSender`. */
  readonly from: string;
  readonly timeoutMs?: number;
  readonly send?: SendEmail;
}

/**
 * Errors that will not go away by trying again: the message itself is invalid. Everything
 * else is retried, including a wrong API key or sender, which an operator can fix while the
 * mail waits in the outbox.
 */
const permanentErrors = new Set([
  'validation_error',
  'missing_required_field',
  'invalid_parameter',
  'invalid_attachment',
  'invalid_idempotency_key',
  'invalid_region',
  'not_found',
  'method_not_allowed',
]);

const defaultTimeoutMs = 10_000;

/** Sends through Resend (https://resend.com) with the official SDK. */
export function createResendMailer({
  apiKey,
  from,
  timeoutMs = defaultTimeoutMs,
  send,
}: ResendMailerOptions): Mailer {
  const sendEmail: SendEmail =
    send ??
    (() => {
      const client = new Resend(apiKey);
      return (payload, options) => client.emails.send(payload, options);
    })();

  return {
    async send(mail: OutgoingMail) {
      const { error } = await sendEmail(
        { from, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text },
        // With the same key Resend sends a mail only once within 24 hours, so a retry after
        // a lost response cannot deliver it twice.
        { idempotencyKey: mail.idempotencyKey, signal: AbortSignal.timeout(timeoutMs) },
      );
      if (error === null) {
        return;
      }
      // The key was already used for a mail with other content: the earlier attempt went
      // through, and a token mail got a newer token since. The recipient has their mail.
      if (error.name === 'invalid_idempotent_request') {
        return;
      }
      throw new MailDeliveryError(
        `resend:${error.name}${error.statusCode === null ? '' : `:${String(error.statusCode)}`}`,
        !permanentErrors.has(error.name),
      );
    },
  };
}

/** A `From` header value; the name is always quoted, so commas or brackets stay harmless. */
export function formatSender(name: string, address: string): string {
  const quoted = name.replace(/["\\]/g, (character) => `\\${character}`);
  return `"${quoted}" <${address}>`;
}
