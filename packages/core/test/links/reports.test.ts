import { describe, expect, it } from 'vitest';

import {
  abuseReportPageSize,
  checkAbuseReport,
  createAbuseReportMail,
  createAbuseReportService,
  createLinkModerationService,
  createLinkService,
  ForbiddenError,
  isValidationError,
  NotFoundError,
} from '../../src/index.ts';
import {
  InMemoryAbuseReports,
  InMemoryLinkModeration,
  InMemoryLinks,
  RecordingMailQueue,
} from '../../src/testing.ts';

import type { AbuseReportInput, AccountUser, QueuedOperatorMail } from '../../src/index.ts';

function user(id: string, role: AccountUser['role'] = 'user'): AccountUser {
  return {
    id,
    email: `${id}@example.org`,
    username: role === 'admin' ? 'ada' : 'finn',
    role,
    emailVerifiedAt: new Date(Date.UTC(2025, 0, 1)),
  };
}

const finn = user('00000000-0000-4000-8000-000000000001');
const ada = user('00000000-0000-4000-8000-000000000002', 'admin');

async function setup({ notifyOperators = true } = {}) {
  let clock = Date.UTC(2026, 0, 1);
  const now = () => new Date(clock);
  const usernameOf = (id: string) =>
    [finn, ada].find((candidate) => candidate.id === id)?.username ?? null;
  const links = new InMemoryLinks(now);
  const reports = new InMemoryAbuseReports(links, usernameOf);
  const mail = new RecordingMailQueue();
  const linkService = createLinkService({
    links,
    listedDomains: links,
    policy: { ownHostnames: ['short.example'], blockedDomains: [] },
    now,
  });
  const service = createAbuseReportService({ reports, mail, notifyOperators, now });
  const moderation = createLinkModerationService({
    moderation: new InMemoryLinkModeration(links, usernameOf, reports),
    mail: new RecordingMailQueue(),
    now,
  });
  const link = await linkService.create(finn, {
    targetUrl: 'https://phish.example/login',
    alias: 'free-prize',
  });
  /** What the form does: check first, then hand the checked report over. */
  const submit = async (input: AbuseReportInput) => service.submit(checkAbuseReport(input));
  const advance = (ms: number) => {
    clock += ms;
  };
  return { links, reports, mail, linkService, service, submit, moderation, link, advance };
}

async function fieldErrorsOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (isValidationError(error)) {
      return error.fieldErrors;
    }
    throw error;
  }
  throw new Error('expected a validation error');
}

describe('abuse reports', () => {
  it('stores a report about an existing link and tells the operators', async () => {
    const { reports, mail, link, submit } = await setup();
    expect(
      await submit({
        code: link.code,
        category: 'phishing',
        description: '  Asks for my bank login.  ',
      }),
    ).toBe('stored');
    expect(reports.rows).toMatchObject([
      {
        linkId: link.id,
        code: 'free-prize',
        category: 'phishing',
        description: 'Asks for my bank login.',
        status: 'open',
        resolvedAt: null,
      },
    ]);
    expect(mail.requests).toEqual([
      { kind: 'abuse_report', userId: null, locale: 'en', abuseReportId: reports.rows[0]?.id },
    ]);
  });

  it('sends no mail when no operator address is configured', async () => {
    const { reports, mail, link, submit } = await setup({ notifyOperators: false });
    await submit({ code: link.code, category: 'spam', description: '' });
    expect(reports.rows).toHaveLength(1);
    expect(reports.rows[0]?.description).toBeNull();
    expect(mail.requests).toEqual([]);
  });

  it('accepts a well-formed code without a link but stores nothing and tells nobody', async () => {
    const { reports, mail, submit } = await setup();
    expect(await submit({ code: 'Abc2345', category: 'spam', description: '' })).toBe('ignored');
    expect(reports.rows).toEqual([]);
    expect(mail.requests).toEqual([]);
  });

  it('refuses a missing or malformed link, an unknown category and a long description', async () => {
    const { reports, submit } = await setup();
    expect(await fieldErrorsOf(submit({ code: '', category: '', description: '' }))).toEqual({
      link: ['link.required'],
      category: ['category.required'],
    });
    expect(
      await fieldErrorsOf(
        submit({ code: 'no/code', category: 'scam', description: 'x'.repeat(1001) }),
      ),
    ).toEqual({
      link: ['link.invalid'],
      category: ['category.required'],
      description: ['description.tooLong'],
    });
    // Counted in characters as a reader sees them, not in UTF-16 units.
    await submit({ code: 'free-prize', category: 'other', description: '🎣'.repeat(1000) });
    expect(reports.rows).toHaveLength(1);
  });

  it('lists reports for admins only, newest first and in pages', async () => {
    const { service, link, advance, submit } = await setup();
    for (let index = 0; index < abuseReportPageSize + 2; index += 1) {
      await submit({ code: link.code, category: 'spam', description: String(index) });
      advance(1000);
    }
    await expect(service.list(finn, { status: 'open', page: 1 })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const first = await service.list(ada, { status: 'open', page: 1 });
    expect(first.total).toBe(abuseReportPageSize + 2);
    expect(first.reports).toHaveLength(abuseReportPageSize);
    expect(first.reports[0]).toMatchObject({
      description: String(abuseReportPageSize + 1),
      linkBlocked: false,
    });
    const second = await service.list(ada, { status: 'open', page: 2 });
    expect(second.reports.map((report) => report.description)).toEqual(['1', '0']);
    // A page out of range starts over at the first.
    expect((await service.list(ada, { status: 'open', page: 0 })).reports[0]).toEqual(
      first.reports[0],
    );
    expect(await service.list(ada, { status: 'resolved', page: 1 })).toEqual({
      reports: [],
      total: 0,
    });
  });

  it('lets admins resolve a report, once', async () => {
    const { service, reports, link, advance, submit } = await setup();
    await submit({ code: link.code, category: 'spam', description: '' });
    const id = reports.rows[0]?.id ?? '';
    await expect(service.resolve(finn, id)).rejects.toBeInstanceOf(ForbiddenError);
    advance(60_000);
    await service.resolve(ada, id);
    const [resolved] = (await service.list(ada, { status: 'resolved', page: 1 })).reports;
    expect(resolved).toMatchObject({
      status: 'resolved',
      resolvedAt: new Date(Date.UTC(2026, 0, 1, 0, 1)),
      resolvedByUsername: 'ada',
    });
    advance(60_000);
    await service.resolve(ada, id);
    expect(reports.rows[0]?.resolvedAt).toEqual(new Date(Date.UTC(2026, 0, 1, 0, 1)));
    await expect(service.resolve(ada, crypto.randomUUID())).rejects.toBeInstanceOf(NotFoundError);
  });

  it('resolves the open reports of a link when an admin blocks it', async () => {
    const { service, moderation, linkService, link, submit } = await setup();
    const other = await linkService.create(finn, { targetUrl: 'https://fine.example/' });
    await submit({ code: link.code, category: 'phishing', description: '' });
    await submit({ code: other.code, category: 'spam', description: '' });
    await moderation.block(ada, link.id, { reason: 'phishing', note: '' });

    const open = await service.list(ada, { status: 'open', page: 1 });
    expect(open.reports.map((report) => report.code)).toEqual([other.code]);
    const [resolved] = (await service.list(ada, { status: 'resolved', page: 1 })).reports;
    expect(resolved).toMatchObject({
      code: link.code,
      resolvedByUsername: 'ada',
      linkBlocked: true,
    });
  });

  it('keeps a report when its link is deleted', async () => {
    const { service, linkService, link, submit } = await setup();
    await submit({ code: link.code, category: 'malware', description: '' });
    await linkService.delete(finn, link.id);
    const [report] = (await service.list(ada, { status: 'open', page: 1 })).reports;
    expect(report).toMatchObject({ code: 'free-prize', linkId: null, linkBlocked: null });
  });
});

describe('abuse report mail', () => {
  it('names the link and the category, never the description', async () => {
    const { reports, link, submit } = await setup();
    await submit({ code: link.code, category: 'phishing', description: 'Secret detail' });
    const mails = createAbuseReportMail({
      reports,
      shortLinkText: (code) => `short.example/${code}`,
      reportsUrl: 'https://app.example.com/admin/reports',
    });
    const queued: QueuedOperatorMail = {
      kind: 'abuse_report',
      userId: null,
      locale: 'en',
      abuseReportId: reports.rows[0]?.id ?? '',
      id: crypto.randomUUID(),
      attempts: 1,
      admitted: true,
    };
    const content = await mails.abuse_report(queued);
    expect(content).toEqual({
      kind: 'abuse_report',
      shortLink: 'short.example/free-prize',
      category: 'phishing',
      reportsUrl: 'https://app.example.com/admin/reports',
    });
    expect(JSON.stringify(content)).not.toContain('Secret');
  });

  it('is not needed once the report is resolved or gone', async () => {
    const { service, reports, link, submit } = await setup();
    await submit({ code: link.code, category: 'spam', description: '' });
    const mails = createAbuseReportMail({
      reports,
      shortLinkText: (code) => code,
      reportsUrl: 'https://app.example.com/admin/reports',
    });
    const queued = (abuseReportId: string): QueuedOperatorMail => ({
      kind: 'abuse_report',
      userId: null,
      locale: 'en',
      abuseReportId,
      id: crypto.randomUUID(),
      attempts: 1,
      admitted: true,
    });
    const id = reports.rows[0]?.id ?? '';
    await service.resolve(ada, id);
    expect(await mails.abuse_report(queued(id))).toBeNull();
    expect(await mails.abuse_report(queued(crypto.randomUUID()))).toBeNull();
  });
});
