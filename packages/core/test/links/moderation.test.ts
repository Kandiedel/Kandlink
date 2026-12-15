import { describe, expect, it } from 'vitest';

import {
  ConflictError,
  createLinkModerationMails,
  createLinkModerationService,
  createLinkService,
  ForbiddenError,
  isValidationError,
  linkBlockedConflict,
  moderationConflicts,
  NotFoundError,
} from '../../src/index.ts';
import {
  InMemoryLinkCache,
  InMemoryLinkModeration,
  InMemoryLinks,
  RecordingMailQueue,
} from '../../src/testing.ts';

import type { AccountUser, QueuedAccountMail } from '../../src/index.ts';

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

async function setup() {
  let clock = Date.UTC(2026, 0, 1);
  const now = () => new Date(clock);
  const links = new InMemoryLinks(now);
  const cache = new InMemoryLinkCache();
  const mail = new RecordingMailQueue();
  const moderation = new InMemoryLinkModeration(
    links,
    (id) => [finn, ada].find((candidate) => candidate.id === id)?.username ?? null,
  );
  const linkService = createLinkService({
    links,
    listedDomains: links,
    cache,
    policy: { ownHostnames: ['short.example'], blockedDomains: [] },
    now,
  });
  const service = createLinkModerationService({ moderation, mail, cache, now });
  const link = await linkService.create(finn, {
    targetUrl: 'https://phish.example/login',
    alias: 'free-prize',
  });
  cache.invalidated.length = 0;
  const advance = (ms: number) => {
    clock += ms;
  };
  return { links, cache, mail, moderation, linkService, service, link, advance };
}

describe('link moderation', () => {
  it('is for admins only', async () => {
    const { service, link } = await setup();
    await expect(service.find(finn, link.code)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.block(finn, link.id, { reason: 'spam', note: '' })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(service.unblock(finn, link.id, { note: '' })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('finds any link by its code, with its owner', async () => {
    const { service, link } = await setup();
    const found = await service.find(ada, 'free-prize');
    expect(found.link).toMatchObject({ id: link.id, owner: { id: finn.id, username: 'finn' } });
    expect(found.history).toEqual([]);
    await expect(service.find(ada, 'unknown-code')).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.find(ada, '../etc')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('blocks a link, records why, drops the cached redirect and tells the owner', async () => {
    const { service, link, cache, mail } = await setup();
    const blocked = await service.block(ada, link.id, {
      reason: 'phishing',
      note: '  Copies a bank login.  ',
    });
    expect(blocked).toMatchObject({
      blockedAt: new Date(Date.UTC(2026, 0, 1)),
      blockReason: 'phishing',
    });
    expect(cache.invalidated).toEqual(['free-prize']);
    expect(mail.requests).toEqual([
      { kind: 'link_blocked', userId: finn.id, locale: 'en', linkId: link.id },
    ]);
    const { history } = await service.find(ada, link.code);
    expect(history).toMatchObject([
      { action: 'block', reason: 'phishing', note: 'Copies a bank login.', adminUsername: 'ada' },
    ]);
  });

  it('lifts a block, newest event first in the history', async () => {
    const { service, link, mail, advance } = await setup();
    await service.block(ada, link.id, { reason: 'spam', note: '' });
    advance(60_000);
    const unblocked = await service.unblock(ada, link.id, { note: 'Owner explained it.' });
    expect(unblocked).toMatchObject({ blockedAt: null, blockReason: null });
    expect(mail.requests.at(-1)).toEqual({
      kind: 'link_unblocked',
      userId: finn.id,
      locale: 'en',
      linkId: link.id,
    });
    const { history } = await service.find(ada, link.code);
    expect(history.map((event) => [event.action, event.reason, event.note])).toEqual([
      ['unblock', null, 'Owner explained it.'],
      ['block', 'spam', null],
    ]);
  });

  it('refuses to block twice, to lift a block that is not there and unknown links', async () => {
    const { service, link, mail } = await setup();
    await expect(service.unblock(ada, link.id, { note: '' })).rejects.toMatchObject(
      new ConflictError(moderationConflicts.notBlocked),
    );
    await service.block(ada, link.id, { reason: 'spam', note: '' });
    await expect(
      service.block(ada, link.id, { reason: 'malware', note: '' }),
    ).rejects.toMatchObject(new ConflictError(moderationConflicts.alreadyBlocked));
    await expect(
      service.block(ada, '00000000-0000-4000-8000-00000000ffff', { reason: 'spam', note: '' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(mail.requests).toHaveLength(1);
  });

  it('refuses notes longer than 1000 characters', async () => {
    const { service, link } = await setup();
    const error: unknown = await service
      .block(ada, link.id, { reason: 'other', note: 'x'.repeat(1001) })
      .catch((caught: unknown) => caught);
    expect(isValidationError(error) && error.fieldErrors).toEqual({ note: ['note.tooLong'] });
    await service.block(ada, link.id, { reason: 'other', note: 'x'.repeat(1000) });
  });

  it('leaves the owner only deleting a blocked link', async () => {
    const { service, linkService, link } = await setup();
    await service.block(ada, link.id, { reason: 'phishing', note: '' });
    for (const change of [
      { status: 'active' as const },
      { targetUrl: 'https://example.org/' },
      { title: 'Harmless' },
    ]) {
      await expect(linkService.update(finn, link.id, change)).rejects.toMatchObject(
        new ConflictError(linkBlockedConflict),
      );
    }
    expect(await linkService.get(finn, link.id)).toMatchObject({
      targetUrl: 'https://phish.example/login',
      blockReason: 'phishing',
    });
    await linkService.delete(finn, link.id);
    await expect(linkService.get(finn, link.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lists blocked links under their own filter only', async () => {
    const { service, linkService, link } = await setup();
    await linkService.create(finn, { targetUrl: 'https://example.org/' });
    await service.block(ada, link.id, { reason: 'spam', note: '' });
    const ids = async (state: 'active' | 'blocked' | 'disabled') =>
      (await linkService.list(finn, { search: null, state, sort: 'newest', page: 1 })).links.map(
        (listed) => listed.code,
      );
    expect(await ids('blocked')).toEqual(['free-prize']);
    expect(await ids('active')).not.toContain('free-prize');
    expect(await ids('disabled')).toEqual([]);
  });
});

describe('moderation mails', () => {
  function queued(kind: 'link_blocked' | 'link_unblocked', linkId: string): QueuedAccountMail {
    return {
      id: 'mail-1',
      kind,
      userId: finn.id,
      locale: 'en',
      linkId,
      attempts: 1,
      admitted: true,
    };
  }

  it('name the short link, the reason and the way to the link', async () => {
    const { links, service, link } = await setup();
    const mails = createLinkModerationMails({
      links,
      shortLinkText: (code) => `short.example/${code}`,
      linkUrl: (id) => `https://app.example/links/${id}`,
    });
    await service.block(ada, link.id, { reason: 'malware', note: 'internal' });
    expect(await mails.link_blocked(finn, 'mail-1', queued('link_blocked', link.id))).toEqual({
      kind: 'link_blocked',
      username: 'finn',
      shortLink: 'short.example/free-prize',
      reason: 'malware',
      linkUrl: `https://app.example/links/${link.id}`,
    });
    // The block is still in place: the notice that it was lifted is not needed (yet).
    expect(
      await mails.link_unblocked(finn, 'mail-2', queued('link_unblocked', link.id)),
    ).toBeNull();

    await service.unblock(ada, link.id, { note: '' });
    expect(await mails.link_blocked(finn, 'mail-1', queued('link_blocked', link.id))).toBeNull();
    expect(
      await mails.link_unblocked(finn, 'mail-2', queued('link_unblocked', link.id)),
    ).toMatchObject({ kind: 'link_unblocked', shortLink: 'short.example/free-prize' });
  });

  it('are not needed once the link is gone, and never about a link of someone else', async () => {
    const { links, linkService, service, link } = await setup();
    const mails = createLinkModerationMails({
      links,
      shortLinkText: (code) => code,
      linkUrl: (id) => id,
    });
    await service.block(ada, link.id, { reason: 'spam', note: '' });
    expect(await mails.link_blocked(ada, 'mail-1', queued('link_blocked', link.id))).toBeNull();
    await linkService.delete(finn, link.id);
    expect(await mails.link_blocked(finn, 'mail-1', queued('link_blocked', link.id))).toBeNull();
  });
});
