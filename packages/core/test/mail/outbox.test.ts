import { describe, expect, it, vi } from 'vitest';

import { createMailOutbox, MailDeliveryError, retryDelayMs } from '../../src/index.ts';
import { InMemoryMailOutbox, InMemoryUsers, RecordingMailer } from '../../src/testing.ts';

import type { MailContent, MailEvent, MailRenderer, RecipientLimit } from '../../src/index.ts';

const policy = {
  maxAttempts: 3,
  firstRetryDelayMs: 1_000,
  maxRetryDelayMs: 1_500,
  leaseMs: 10_000,
  batchSize: 10,
};

const render: MailRenderer = (content, locale) => ({
  subject: `${content.kind} ${locale}`,
  html:
    content.kind === 'email_verification'
      ? `<a href="${content.verifyUrl}">${content.username}</a>`
      : content.kind === 'link_blocked'
        ? `<a href="${content.linkUrl}">${content.shortLink}</a>`
        : `<p>${label(content)}</p>`,
  text: label(content),
});

function label(content: MailContent): string {
  return 'username' in content ? content.username : content.kind;
}

async function setup(
  limit: RecipientLimit = () => Promise.resolve('allowed'),
  operatorAddress: string | null = 'Abuse@Example.com',
) {
  let clock = Date.UTC(2026, 0, 1);
  const users = new InMemoryUsers();
  await users.create({ email: 'Finn@Example.com', username: 'finn', passwordHash: '!' });
  const user = users.rows[0];
  if (user === undefined) {
    throw new Error('user was not created');
  }
  const store = new InMemoryMailOutbox();
  const mailer = new RecordingMailer();
  const events: MailEvent[] = [];
  const recipientLimit = vi.fn(limit);
  const outbox = createMailOutbox({
    outbox: store,
    users,
    mailer,
    render,
    prepare: {
      account_exists: (account) => ({
        kind: 'account_exists',
        username: account.username,
        signInUrl: 'https://app.example.com/login',
      }),
      email_verification: (account, mailId) =>
        account.emailVerifiedAt === null
          ? {
              kind: 'email_verification',
              username: account.username,
              verifyUrl: `https://app.example.com/verify-email?token=${mailId}`,
              validForHours: 24,
            }
          : null,
      password_reset: (account, mailId) => ({
        kind: 'password_reset',
        username: account.username,
        resetUrl: `https://app.example.com/reset-password?token=${mailId}`,
        validForMinutes: 30,
      }),
      password_changed: (account) => ({
        kind: 'password_changed',
        username: account.username,
        resetUrl: 'https://app.example.com/forgot-password',
      }),
      email_change_old: (account, mailId) => ({
        kind: 'email_change_old',
        username: account.username,
        newEmail: 'new@example.com',
        confirmUrl: `https://app.example.com/confirm-email-change?token=${mailId}`,
        validForHours: 24,
      }),
      email_change_new: (account, mailId) => ({
        kind: 'email_change_new',
        username: account.username,
        confirmUrl: `https://app.example.com/confirm-email-change?token=${mailId}`,
        validForHours: 24,
      }),
      email_change_taken: () => ({
        kind: 'email_change_taken',
        signInUrl: 'https://app.example.com/login',
      }),
      email_changed: (account) => ({
        kind: 'email_changed',
        username: account.username,
        newEmail: account.email,
        signInUrl: 'https://app.example.com/login',
      }),
      api_key_created: (account) => ({
        kind: 'api_key_created',
        username: account.username,
        manageUrl: 'https://app.example.com/account/api-keys',
      }),
      account_deleted: () => ({
        kind: 'account_deleted',
        signUpUrl: 'https://app.example.com/signup',
      }),
      link_blocked: (account, _mailId, mail) => ({
        kind: 'link_blocked',
        username: account.username,
        shortLink: 'short.example/abc1234',
        reason: 'spam',
        linkUrl: `https://app.example.com/links/${mail.linkId ?? ''}`,
      }),
      link_unblocked: (account, _mailId, mail) => ({
        kind: 'link_unblocked',
        username: account.username,
        shortLink: 'short.example/abc1234',
        linkUrl: `https://app.example.com/links/${mail.linkId ?? ''}`,
      }),
      abuse_report: (mail) =>
        mail.abuseReportId === 'gone'
          ? null
          : {
              kind: 'abuse_report',
              shortLink: 'short.example/abc1234',
              category: 'phishing',
              reportsUrl: `https://app.example.com/admin/reports#${mail.abuseReportId}`,
            },
    },
    operatorAddress,
    recipients: {
      email_changed: (_account, mail) => mail.recipient ?? null,
      email_change_taken: () => null,
    },
    recipientLimit,
    onEvent: (event) => events.push(event),
    policy,
    now: () => new Date(clock),
  });
  const advance = (ms: number) => {
    clock += ms;
  };
  return { users, user, store, mailer, events, recipientLimit, outbox, advance };
}

describe('mail outbox', () => {
  it('sends to the current address of the account, in the requested language', async () => {
    const { user, store, mailer, events, outbox } = await setup();
    await outbox.enqueue({ kind: 'account_exists', userId: user.id, locale: 'de' });
    expect(mailer.sent).toEqual([]);
    const [mailId] = store.rows.keys();

    expect(await outbox.deliverDue()).toBe(1);
    expect(mailer.sent).toEqual([
      {
        to: 'Finn@Example.com',
        // A retry after a lost response is recognized as the same mail by the provider.
        idempotencyKey: mailId,
        subject: 'account_exists de',
        html: '<p>finn</p>',
        text: 'finn',
      },
    ]);
    expect(store.rows.size).toBe(0);
    expect(events).toMatchObject([{ type: 'sent', kind: 'account_exists', userId: user.id }]);
    expect(JSON.stringify(events)).not.toContain('Example.com');
  });

  it('drops mails over the per-recipient limit without sending them', async () => {
    const { user, store, mailer, events, outbox, recipientLimit } = await setup(() =>
      Promise.resolve('limited'),
    );
    await outbox.enqueue({ kind: 'account_exists', userId: user.id, locale: 'en' });
    await outbox.deliverDue();
    expect(recipientLimit).toHaveBeenCalledWith('account_exists', 'Finn@Example.com');
    expect(mailer.sent).toEqual([]);
    expect(store.rows.size).toBe(0);
    expect(events).toMatchObject([{ type: 'skipped', reason: 'recipientLimit' }]);
  });

  it('keeps mails while the limit cannot be checked, instead of sending or dropping them', async () => {
    const { user, store, mailer, events, outbox, recipientLimit, advance } = await setup();
    recipientLimit.mockResolvedValueOnce('unavailable');
    await outbox.enqueue({ kind: 'account_exists', userId: user.id, locale: 'en' });
    await outbox.deliverDue();
    expect(mailer.sent).toEqual([]);
    expect(store.rows.size).toBe(1);
    expect(events).toMatchObject([{ type: 'retry', attempts: 1 }]);

    advance(policy.firstRetryDelayMs);
    await outbox.deliverDue();
    expect(mailer.sent).toHaveLength(1);
  });

  it('counts a mail against the limit only once, however often it is retried', async () => {
    const { user, mailer, outbox, recipientLimit, advance } = await setup();
    mailer.fail(new MailDeliveryError('resend:rate_limit_exceeded', true));
    await outbox.enqueue({ kind: 'account_exists', userId: user.id, locale: 'en' });
    await outbox.deliverDue();
    advance(policy.firstRetryDelayMs);
    await outbox.deliverDue();
    expect(mailer.sent).toHaveLength(1);
    expect(recipientLimit).toHaveBeenCalledOnce();
  });

  it('hands the mail ID to the preparer and drops mails that are no longer needed', async () => {
    const { user, users, store, mailer, events, outbox } = await setup();
    await outbox.enqueue({ kind: 'email_verification', userId: user.id, locale: 'en' });
    const [mailId] = store.rows.keys();
    await outbox.deliverDue();
    expect(mailer.sent[0]?.html).toContain(`token=${String(mailId)}`);

    users.confirmEmail(user.id, new Date());
    await outbox.enqueue({ kind: 'email_verification', userId: user.id, locale: 'en' });
    await outbox.deliverDue();
    expect(mailer.sent).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ type: 'skipped', reason: 'notNeeded' });
  });

  it('hands the queued mail with its link to the preparer', async () => {
    const { user, mailer, outbox } = await setup();
    const linkId = '00000000-0000-4000-8000-000000000009';
    await outbox.enqueue({ kind: 'link_blocked', userId: user.id, locale: 'en', linkId });
    await outbox.deliverDue();
    expect(mailer.sent[0]?.html).toContain(`/links/${linkId}`);
  });

  it('sends to another address where the kind says so, and counts the limit for it', async () => {
    const { user, store, mailer, events, outbox, recipientLimit } = await setup();
    await outbox.enqueue({
      kind: 'email_changed',
      userId: user.id,
      locale: 'en',
      recipient: 'Old@Example.com',
    });
    await outbox.deliverDue();
    expect(recipientLimit).toHaveBeenCalledWith('email_changed', 'Old@Example.com');
    expect(mailer.sent).toMatchObject([{ to: 'Old@Example.com', text: 'finn' }]);
    expect(store.rows.size).toBe(0);
    expect(JSON.stringify(events)).not.toContain('Example.com');
  });

  it('drops a mail whose recipient is gone', async () => {
    const { user, store, mailer, events, outbox, recipientLimit } = await setup();
    await outbox.enqueue({ kind: 'email_change_taken', userId: user.id, locale: 'en' });
    await outbox.deliverDue();
    expect(mailer.sent).toEqual([]);
    expect(recipientLimit).not.toHaveBeenCalled();
    expect(store.rows.size).toBe(0);
    expect(events).toMatchObject([{ type: 'skipped', reason: 'notNeeded' }]);
  });

  it('skips mails of deleted accounts', async () => {
    const { user, users, mailer, events, outbox } = await setup();
    await outbox.enqueue({ kind: 'account_exists', userId: user.id, locale: 'en' });
    users.rows.length = 0;
    await outbox.deliverDue();
    expect(mailer.sent).toEqual([]);
    expect(events).toMatchObject([{ type: 'skipped', reason: 'accountDeleted' }]);
  });

  it('sends a mail without an account to the address it carries, under its limit', async () => {
    const { users, store, mailer, events, outbox, recipientLimit } = await setup();
    users.rows.length = 0;
    await outbox.enqueue({
      kind: 'account_deleted',
      userId: null,
      locale: 'de',
      recipient: 'Gone@Example.com',
    });
    await outbox.deliverDue();
    expect(recipientLimit).toHaveBeenCalledWith('account_deleted', 'Gone@Example.com');
    expect(mailer.sent).toMatchObject([
      { to: 'Gone@Example.com', subject: 'account_deleted de', text: 'account_deleted' },
    ]);
    expect(store.rows.size).toBe(0);
    expect(events).toMatchObject([{ type: 'sent', kind: 'account_deleted', userId: null }]);
    expect(JSON.stringify(events)).not.toContain('Example.com');
  });

  it('sends a mail to the operators to their configured address, under its limit', async () => {
    const { store, mailer, events, outbox, recipientLimit } = await setup();
    await outbox.enqueue({
      kind: 'abuse_report',
      userId: null,
      locale: 'en',
      abuseReportId: 'report-1',
    });
    await outbox.deliverDue();
    expect(recipientLimit).toHaveBeenCalledWith('abuse_report', 'Abuse@Example.com');
    expect(mailer.sent).toMatchObject([
      { to: 'Abuse@Example.com', subject: 'abuse_report en', text: 'abuse_report' },
    ]);
    expect(store.rows.size).toBe(0);
    expect(events).toMatchObject([{ type: 'sent', kind: 'abuse_report', userId: null }]);
    expect(JSON.stringify(events)).not.toContain('Example.com');
  });

  it('drops a mail to the operators when no address is configured or its report is gone', async () => {
    const withoutAddress = await setup(undefined, null);
    await withoutAddress.outbox.enqueue({
      kind: 'abuse_report',
      userId: null,
      locale: 'en',
      abuseReportId: 'report-1',
    });
    await withoutAddress.outbox.deliverDue();
    expect(withoutAddress.mailer.sent).toEqual([]);
    expect(withoutAddress.recipientLimit).not.toHaveBeenCalled();
    expect(withoutAddress.events).toMatchObject([{ type: 'skipped', reason: 'notNeeded' }]);

    const { mailer, events, outbox, store } = await setup();
    await outbox.enqueue({
      kind: 'abuse_report',
      userId: null,
      locale: 'en',
      abuseReportId: 'gone',
    });
    await outbox.deliverDue();
    expect(mailer.sent).toEqual([]);
    expect(store.rows.size).toBe(0);
    expect(events).toMatchObject([{ type: 'skipped', reason: 'notNeeded' }]);
  });

  it('keeps a mail without an account for later when the provider fails', async () => {
    const { store, mailer, events, outbox } = await setup();
    mailer.fail(new MailDeliveryError('outage', true));
    await outbox.enqueue({
      kind: 'account_deleted',
      userId: null,
      locale: 'en',
      recipient: 'gone@example.com',
    });
    await outbox.deliverDue();
    expect(mailer.sent).toEqual([]);
    expect(store.rows.size).toBe(1);
    expect(events).toMatchObject([{ type: 'retry', userId: null }]);
  });

  it('retries temporary failures with growing delays and gives up after the last attempt', async () => {
    const { user, store, mailer, events, outbox, advance } = await setup();
    for (let attempt = 0; attempt < policy.maxAttempts; attempt += 1) {
      mailer.fail(new Error('connection reset'));
    }
    await outbox.enqueue({ kind: 'account_exists', userId: user.id, locale: 'en' });

    await outbox.deliverDue();
    advance(999);
    expect(await outbox.deliverDue()).toBe(0);
    advance(1);
    expect(await outbox.deliverDue()).toBe(1);
    advance(1_500);
    expect(await outbox.deliverDue()).toBe(1);

    expect(events.map((event) => event.type)).toEqual(['retry', 'retry', 'failed']);
    expect(events[0]).toMatchObject({ nextAttemptAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 1)) });
    expect(store.rows.size).toBe(0);
    expect(mailer.sent).toEqual([]);
  });

  it('gives up at once on failures that can never succeed', async () => {
    const { user, store, mailer, events, outbox } = await setup();
    mailer.fail(new MailDeliveryError('resend:validation_error:422', false));
    await outbox.enqueue({ kind: 'account_exists', userId: user.id, locale: 'en' });
    await outbox.deliverDue();
    expect(events).toMatchObject([{ type: 'failed', attempts: 1 }]);
    expect(store.rows.size).toBe(0);
  });

  it('hides a claimed mail from other rounds until its lease ends', async () => {
    const { user, store, mailer, outbox } = await setup();
    await outbox.enqueue({ kind: 'account_exists', userId: user.id, locale: 'en' });
    // Another worker claims the mail and stops responding.
    await store.claimDue({
      now: new Date(Date.UTC(2026, 0, 1)),
      leaseUntil: new Date(Date.UTC(2026, 0, 2)),
      limit: 1,
    });
    expect(await outbox.deliverDue()).toBe(0);
    expect(mailer.sent).toEqual([]);
  });
});

describe('retryDelayMs', () => {
  it('doubles the delay with every attempt up to the maximum', () => {
    const delays = [1, 2, 3, 4, 8].map((attempts) =>
      retryDelayMs(attempts, { ...policy, maxRetryDelayMs: 10_000 }),
    );
    expect(delays).toEqual([1_000, 2_000, 4_000, 8_000, 10_000]);
  });
});
