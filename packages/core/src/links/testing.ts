/**
 * In-memory link storage for tests of code that uses the link services. Never import this
 * from application code.
 */
import { randomUUID } from 'node:crypto';

import type { CreateLinkResult, Link, LinkChanges, LinkRepository, NewLink } from './ports.ts';
import type {
  LinkCacheInvalidation,
  RedirectCache,
  RedirectTarget,
  RedirectTargetSource,
} from './redirects.ts';

/** Link storage in memory, with the same code and ownership rules as PostgreSQL. */
export class InMemoryLinks implements LinkRepository, RedirectTargetSource {
  rows: Link[] = [];
  readonly retiredCodes = new Set<string>();

  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  create(link: NewLink): Promise<CreateLinkResult> {
    if (this.retiredCodes.has(link.code) || this.rows.some((row) => row.code === link.code)) {
      return Promise.resolve({ created: false });
    }
    const at = this.now();
    const row: Link = { id: randomUUID(), status: 'active', createdAt: at, updatedAt: at, ...link };
    this.rows.push(row);
    return Promise.resolve({ created: true, link: row });
  }

  findByCode(code: string): Promise<RedirectTarget | null> {
    const row = this.rows.find((candidate) => candidate.code === code);
    return Promise.resolve(
      row === undefined
        ? null
        : { id: row.id, targetUrl: row.targetUrl, status: row.status, expiresAt: row.expiresAt },
    );
  }

  findOwned(userId: string, id: string) {
    return Promise.resolve(this.rows.find((row) => row.id === id && row.userId === userId) ?? null);
  }

  listOwned(userId: string, { limit }: { readonly limit: number }) {
    return Promise.resolve(
      this.rows
        .filter((row) => row.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit),
    );
  }

  updateOwned(userId: string, id: string, changes: LinkChanges) {
    const index = this.rows.findIndex((row) => row.id === id && row.userId === userId);
    const row = this.rows[index];
    if (row === undefined) {
      return Promise.resolve(null);
    }
    const updated: Link = { ...row, ...changes, updatedAt: this.now() };
    this.rows[index] = updated;
    return Promise.resolve(updated);
  }

  deleteOwned(userId: string, id: string) {
    const row = this.rows.find((candidate) => candidate.id === id && candidate.userId === userId);
    if (row === undefined) {
      return Promise.resolve(false);
    }
    this.rows = this.rows.filter((candidate) => candidate !== row);
    this.retiredCodes.add(row.code);
    return Promise.resolve(true);
  }
}

/** A link cache in memory that records what was invalidated; `failing` makes it throw. */
export class InMemoryLinkCache implements RedirectCache, LinkCacheInvalidation {
  readonly entries = new Map<string, RedirectTarget | null>();
  readonly invalidated: string[] = [];
  failing = false;

  get(code: string): Promise<RedirectTarget | null | undefined> {
    return this.failing ? this.#failure() : Promise.resolve(this.entries.get(code));
  }

  set(code: string, target: RedirectTarget | null): Promise<void> {
    if (this.failing) {
      return this.#failure();
    }
    this.entries.set(code, target);
    return Promise.resolve();
  }

  invalidate(code: string): Promise<void> {
    if (this.failing) {
      return this.#failure();
    }
    this.invalidated.push(code);
    this.entries.delete(code);
    return Promise.resolve();
  }

  #failure(): Promise<never> {
    return Promise.reject(new Error('cache unavailable'));
  }
}
