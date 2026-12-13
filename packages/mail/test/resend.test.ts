import { MailDeliveryError } from '@kandlink/core';
import { describe, expect, it, vi } from 'vitest';

import { createResendMailer, formatSender } from '../src/adapters/resend.ts';

import type { SendEmail } from '../src/adapters/resend.ts';
import type { OutgoingMail } from '@kandlink/core';
import type { CreateEmailResponse } from 'resend';

type ErrorName = Exclude<NonNullable<CreateEmailResponse['error']>['name'], 'resource_in_use'>;

const mail: OutgoingMail = {
  to: 'finn@example.com',
  idempotencyKey: '0190a1b2-0000-7000-8000-000000000001',
  subject: 'Subject',
  html: '<p>Hi</p>',
  text: 'Hi',
};

function mailerWith(result: Awaited<ReturnType<SendEmail>>) {
  const send = vi.fn<SendEmail>(() => Promise.resolve(result));
  const mailer = createResendMailer({ apiKey: 're_test_key', from: '"Brand" <a@b.c>', send });
  return { mailer, send };
}

function failure(name: ErrorName, statusCode: number | null): CreateEmailResponse {
  return { data: null, error: { name, statusCode, message: 'nope' }, headers: null };
}

async function errorOf(promise: Promise<unknown>): Promise<MailDeliveryError> {
  const error: unknown = await promise.then(
    () => undefined,
    (rejection: unknown) => rejection,
  );
  if (!(error instanceof MailDeliveryError)) {
    throw new Error('expected a MailDeliveryError');
  }
  return error;
}

describe('Resend mailer', () => {
  it('sends HTML and text with the outbox ID as idempotency key and a timeout', async () => {
    const { mailer, send } = mailerWith({ data: { id: 'sent-1' }, error: null, headers: null });
    await mailer.send(mail);
    const [payload, options] = send.mock.calls[0] ?? [];
    expect(payload).toEqual({
      from: '"Brand" <a@b.c>',
      to: mail.to,
      subject: 'Subject',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    expect(options?.idempotencyKey).toBe(mail.idempotencyKey);
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it('treats a mail that was already sent with this key as sent', async () => {
    const { mailer } = mailerWith(failure('invalid_idempotent_request', 409));
    await expect(mailer.send(mail)).resolves.toBeUndefined();
  });

  it('retries outages, limits and configuration errors', async () => {
    for (const [name, status] of [
      ['rate_limit_exceeded', 429],
      ['daily_quota_exceeded', 429],
      ['internal_server_error', 500],
      ['application_error', null],
      ['invalid_api_key', 403],
      ['invalid_from_address', 422],
      ['concurrent_idempotent_requests', 409],
    ] as const) {
      const error = await errorOf(mailerWith(failure(name, status)).mailer.send(mail));
      expect(error).toMatchObject({ retryable: true });
      expect(error.code).toBe(
        status === null ? `resend:${name}` : `resend:${name}:${String(status)}`,
      );
    }
  });

  it('gives up on messages that can never be sent', async () => {
    const error = await errorOf(mailerWith(failure('validation_error', 422)).mailer.send(mail));
    expect(error).toMatchObject({ code: 'resend:validation_error:422', retryable: false });
  });

  it('does not put the address or the key into the error', async () => {
    const error = await errorOf(mailerWith(failure('validation_error', 422)).mailer.send(mail));
    expect(error.message).not.toContain('finn@example.com');
    expect(error.message).not.toContain('re_test_key');
  });
});

describe('formatSender', () => {
  it('always quotes the name', () => {
    expect(formatSender('Brand', 'no-reply@example.com')).toBe('"Brand" <no-reply@example.com>');
    expect(formatSender('Brand, "Inc" \\', 'a@b.c')).toBe('"Brand, \\"Inc\\" \\\\" <a@b.c>');
  });
});
