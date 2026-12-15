# kandlink

A production-grade, privacy-friendly URL shortener.

> Status: early development. The project is built step by step; this README grows with it.

## Repository layout

| Path                     | Purpose                                           |
| ------------------------ | ------------------------------------------------- |
| `apps/`                  | Deployable applications: site, web, redirect, API |
| `packages/site-config`   | Domains, origins, brand and provider settings     |
| `packages/core`          | Domain logic shared by all apps                   |
| `packages/db`            | Database schema, migrations and client            |
| `packages/logger`        | Structured logging with redaction                 |
| `packages/server`        | Shared server parts: listen, Valkey, cache, HTTP  |
| `packages/mail`          | Mail templates (EN/DE), Resend and file sender    |
| `packages/ui`            | Design tokens and shared UI components            |
| `packages/i18n`          | Typed translations (EN/DE), preference cookies    |
| `packages/tsconfig`      | Shared TypeScript configurations                  |
| `packages/eslint-config` | Shared ESLint flat configurations                 |
| `assets/brand`           | Original brand assets (logo)                      |

## Requirements

- Node.js 26 (see `.nvmrc`)
- pnpm 12 (version pinned in `package.json` → `packageManager`)

Node.js 26 no longer ships Corepack. Install pnpm once, for example with
`npm install --global pnpm@12`. A globally installed pnpm defers to the version
pinned in `package.json`.

## Getting started

```sh
pnpm install
pnpm verify
```

## Local services

PostgreSQL and Valkey run in Docker for local development:

```sh
cp .env.example .env          # local placeholder credentials
docker compose up -d          # PostgreSQL 18 and Valkey 9, bound to 127.0.0.1
pnpm db:migrate               # apply migrations as the owner role
pnpm db:provision             # create the least-privilege app, redirect and API roles
pnpm db:seed                  # optional: demo accounts, links and clicks (development only)
```

The seed accounts `demo` (user) and `demo-admin` (admin) sign in with the password
`local demo password`. It is public on purpose and only ever set by the development seed.

Migrations are never applied on app start. `pnpm db:generate` creates a new migration
after a schema change in `packages/db/src/schema`.

`pnpm jobs:aggregate-clicks` turns raw clicks older than `CLICK_RETENTION_DAYS` (default 90)
into daily aggregates and removes them. Production runs it once a day; it is safe to run
more often or on several hosts at once.

`pnpm jobs:cleanup` deletes what has run out: email changes that were not confirmed in time
(with their links), sessions that expired or were idle longer than the idle timeout, email
links that expired or were used, and abuse reports resolved more than 90 days ago.
Production runs it once a day; it is safe to run more often or on several hosts at once.

### Troubleshooting

**`password authentication failed for user "kandlink_owner"`**: the postgres image applies
`POSTGRES_USER` and `POSTGRES_PASSWORD` only when its data volume is first initialized.
If the volume was created earlier with other values (for example before `.env` existed
or was changed), the database keeps the old password. Either set the database password
to the one in `.env`:

```sh
docker compose exec postgres psql -U kandlink_owner -d kandlink \
  -c "ALTER ROLE kandlink_owner PASSWORD 'change-me-local-owner'"
```

or recreate the volume, which **deletes all local data**:

```sh
docker compose down -v
docker compose up -d
```

**`password authentication failed for user "kandlink_app"`** (for example from the web
app's mail worker), **`"kandlink_redirect"`** or **`"kandlink_api"`**: the role does not
exist or has another password than the one in `DATABASE_URL`, `REDIRECT_DATABASE_URL` or
`API_DATABASE_URL`. This happens after `docker compose down -v` or a change of these URLs.
`pnpm db:provision` creates the roles or resets their passwords (run it after
`pnpm db:migrate`; the redirect and API roles are granted on existing tables only):

```sh
pnpm db:provision
```

`POSTGRES_PASSWORD` must always match the password in `DATABASE_MIGRATION_URL`. Inside the
container, local socket connections are trusted, so `docker compose exec` works without
the password.

## Web app

The web app (`apps/web`) runs on the address in `APP_ORIGIN`. For local development, point
the origins in `.env` to `*.localhost` subdomains with distinct ports. Browsers resolve these
to your machine, and the language and theme cookies are shared through the parent domain
exactly as in production:

```sh
SITE_ORIGIN=http://kandlink.localhost:5174
APP_ORIGIN=http://app.kandlink.localhost:5173
API_ORIGIN=http://api.kandlink.localhost:5175
SHORT_LINK_ORIGIN=http://kandl.localhost:5176
```

```sh
pnpm dev:web                  # http://app.kandlink.localhost:5173
```

The web app needs PostgreSQL for accounts and sessions (`DATABASE_URL`, the least-privilege
role) and Valkey for rate limiting (`VALKEY_URL`). Start both and prepare the database first,
as described in "Local services" (`docker compose up -d`, `pnpm db:migrate`,
`pnpm db:provision`, optionally `pnpm db:seed` for the demo accounts). When Valkey is down the
app keeps working, logs a warning and skips the limits that allow it; sign-in and sign-up
answer 503 until it is back (see SECURITY.md, "Rate limiting").

Sign-up checks passwords against Have I Been Pwned, which needs outbound HTTPS to
`api.pwnedpasswords.com`. Set `PASSWORD_BREACH_CHECK=off` only where the app has no internet
access.

The dev server refuses to start when `APP_ORIGIN` is not on `localhost` or `*.localhost`.
Chrome, Edge and Firefox resolve `*.localhost` without any setup.

Both development and production run through the app's own HTTP server
(`apps/web/server.ts`). In development it embeds Vite for hot reloading; in production it
serves the client build and the server build:

```sh
pnpm build
pnpm --filter @kandlink/web start   # listens on HOST:PORT (default 0.0.0.0:3000)
```

In production the app runs behind the reverse proxy: set `TRUST_PROXY_HOPS=1` there, so the
visitor's address is taken from the proxy's `X-Forwarded-For` entry instead of the proxy's
own address. Never set it when the app is reachable without the proxy, because clients
could then choose their address freely.

The app also needs two keys: `CSRF_SECRET`, which signs the CSRF tokens of its forms, and
`RATE_LIMIT_KEY_SECRET`, which pseudonymizes client addresses in the rate limit counters.
Generate each one separately per environment and never reuse the placeholders:

```sh
openssl rand -base64 32
```

## Product website

The product website (`apps/site`) runs on `SITE_ORIGIN`: the start page, the imprint
(`/imprint`) and the privacy policy (`/privacy`), in English and German. It has no database,
no Valkey and no secrets. Its pages link into the web app (`APP_ORIGIN`) for signing in and
reporting abuse. The form on the start page sends the long URL to the web app's
`/links/new?url=…`, which fills it in; signed-out visitors keep it through the sign-in.
Every domain, the API key prefix and the retention period on the start page come from the
configuration (`CLICK_RETENTION_DAYS` is read with the same rules as the aggregation job).

```sh
pnpm dev:site                 # http://kandlink.localhost:5174
pnpm --filter @kandlink/site start   # after pnpm build; listens on HOST:PORT
```

The imprint and the privacy policy are templates. Before going live, the operator must
fill in every field marked "to be completed" in `apps/site/app/content/` and have both texts
checked. The privacy policy describes the processing this code does; anything added to the
deployment (other services, longer log retention) must be added there too.

## Redirect service

The redirect service (`apps/redirect`) answers the short links on `SHORT_LINK_ORIGIN`:
`/<code>` redirects to the target (302), `/` leads to the product website, and unknown,
paused, expired or blocked links get a small error page in English or German (blocked
links answer 410 with a neutral notice). Every error page links to the report form of the
web app. It is a plain
`node:http` server without a framework.

```sh
pnpm dev:redirect             # http://kandl.localhost:5176/<code>
```

It reads links with its own database role (`REDIRECT_DATABASE_URL`, see "Local services")
and caches them in Valkey for five minutes (one minute for unknown codes). The web app drops
the cached copy whenever a link is created, changed or deleted, so changes apply at once.
Without Valkey it keeps redirecting from the database.
Clicks are written in batches about once a second; bots, link previews, prefetches and HEAD
requests are not counted (see SECURITY.md, "Click statistics"). Behind the proxy, set
`TRUST_PROXY_HOPS=1` as for the web app; it also needs `RATE_LIMIT_KEY_SECRET`.

The country of a click comes from a local copy of the free
[DB-IP "IP to Country Lite"](https://db-ip.com/db/download/ip-to-country-lite) database
(MMDB format, updated monthly). It is licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), so the privacy page and the docs
have to credit DB-IP. The file is not part of the repository: download it at deployment,
unpack it and set `GEOIP_DATABASE_PATH` to it. The lookup happens in memory, and no
address leaves the service. Without the variable the service runs without countries and
says so at startup; a path that cannot be read stops it.

```sh
pnpm --filter @kandlink/redirect start   # listens on HOST:PORT (default 0.0.0.0:3000)
```

## API

The public REST API (`apps/api`, [Hono](https://hono.dev) on `@hono/node-server`) answers on
`API_ORIGIN` under `/v1`. Every request needs a personal API key from the dashboard
(`/account/api-keys`) as `Authorization: Bearer <key>`. Every key reads links and their
statistics; keys with write access also create, change and delete them.

```sh
pnpm dev:api                  # http://api.kandlink.localhost:5175/v1/links
```

| Endpoint                   | Answer                                                                      |
| -------------------------- | --------------------------------------------------------------------------- |
| `GET /v1/links`            | Own links with clicks; `limit` (1–100, 25), `offset`, `q`, `status`, `sort` |
| `GET /v1/links/{id}`       | One own link                                                                |
| `GET /v1/links/{id}/stats` | Its statistics; `range` = `24h`, `7d`, `30d` (default), `all`               |
| `POST /v1/links`           | Create: `targetUrl`, optional `alias`, `title`, `expiresAt` (write access)  |
| `PATCH /v1/links/{id}`     | Change `targetUrl`, `title`, `status`, `expiresAt` (write access)           |
| `DELETE /v1/links/{id}`    | Delete; the code is never given out again (write access)                    |
| `GET /v1/openapi.json`     | The OpenAPI 3.1 document of all endpoints; needs no key                     |

Bodies are JSON (`Content-Type: application/json`, at most 16 KB); times are ISO 8601 with
an offset, e.g. `2027-01-31T23:00:00Z`. Link creation shares the dashboard's limit of 50 per
hour and account.

Errors are Problem Details (RFC 9457, `application/problem+json`) with a stable `code`.
A link that an admin blocked, or whose target domain is blocked, has the `state` `blocked`:
it can still be read and deleted, but `PATCH` answers 409 `link_blocked`.
The OpenAPI document is generated from the same zod schemas that check the bodies and type
the answers (`apps/api/src/openapi.ts`); a test fails when it and the routes of the app
differ, when it is not valid OpenAPI or when an answer has a field it does not describe.
There are no CORS headers: browsers on other sites cannot use the API, programs can. It
connects with its own database role (`API_DATABASE_URL`), needs Valkey for its rate limits
and `RATE_LIMIT_KEY_SECRET`, and behind the proxy `TRUST_PROXY_HOPS=1`.

```sh
pnpm --filter @kandlink/api start   # listens on HOST:PORT (default 0.0.0.0:3000)
```

## Email

The web app sends account mails through an outbox in PostgreSQL and a background worker
(see [docs/email.md](docs/email.md), also for the Resend and DNS setup). For local
development set `MAIL_PROVIDER=file`, as in `.env.example`: mails are then written to
`apps/web/.mail/` instead of being sent. Open the `.html` files in a browser to see them.
`MAIL_PROVIDER=resend` needs `RESEND_API_KEY`; without it the app does not start.

## Administration

Admins block links that break the rules in the web app under `/admin` (linked from the
account page of admins). They find a link by its code or short link, block it with a reason
(phishing, malware, spam, illegal, other) and an optional internal note, or lift the block.
A blocked link stops redirecting at once and answers 410; the account it belongs to gets a
mail with the reason, can still delete the link, but can neither change nor reactivate it.
Every block and unblock is recorded with admin, reason and note.

The admin role is given and taken only on the command line, with `DATABASE_URL` from
`.env`; there is no way to do it in the app:

```sh
pnpm admin:grant <username>
pnpm admin:revoke <username>
```

Running sessions keep working; every request reads the current role, so a change applies at once.

Anyone can report a link at `/report` in the web app, without an account and without
JavaScript: short link, category and optional details (at most 1,000 characters). Every
error page of the redirect service links there with the code filled in. Admins see the
reports under `/admin/reports`, open ones first, and mark them as done; blocking a link
marks its open reports as done. Set `ABUSE_REPORT_EMAIL` to get a short mail for every new
report (link and category only, at most 20 per hour); without it the reports are only in
the admin area.

Admins keep a list of blocked domains under `/admin/domains`, on top of
`LINK_BLOCKED_DOMAINS`. An entry covers the domain and all its subdomains: new links there
are refused at once, and existing links stop working within a minute (the redirect service
reads the list every 60 seconds) and work again once the entry is removed. Such links count
as blocked for their owners, who can only delete them; they are not blocked one by one and
get no mail.

## Configuration

All domains, origins, brand names and email sender settings come from environment
variables documented in `.env.example`. `@kandlink/site-config` validates them with Zod at
startup and derives everything else (cookie domains, own host names, absolute URLs). An
invalid configuration stops the process with a list of the offending variables.

To change a domain or the brand, change the environment variables only. `pnpm check:domains`
fails if a configured domain is written anywhere outside `.env.example`,
`packages/site-config` or `docs/`.

## Scripts

| Command                 | Description                                                                    |
| ----------------------- | ------------------------------------------------------------------------------ |
| `pnpm lint`             | Generates React Router route types, then ESLint (strict, type-aware, a11y)     |
| `pnpm format`           | Format all files with Prettier                                                 |
| `pnpm format:check`     | Check formatting without writing                                               |
| `pnpm typecheck`        | TypeScript type check of all packages                                          |
| `pnpm test`             | Run all Vitest test projects once                                              |
| `pnpm build`            | Build all packages that have a build step                                      |
| `pnpm verify`           | Run all of the above checks in CI order                                        |
| `pnpm test:integration` | Integration tests against real PostgreSQL and Valkey (needs Docker)            |
| `pnpm test:e2e`         | Builds web app and website, runs their Playwright tests ("End-to-end tests")   |
| `pnpm dev`              | Website, web app, redirect service and API together (needs `.env`)             |
| `pnpm dev:web`          | Web app dev server on `APP_ORIGIN` (needs `.env`, see "Web app")               |
| `pnpm dev:redirect`     | Redirect service on `SHORT_LINK_ORIGIN` (needs `.env`, see "Redirect service") |
| `pnpm dev:site`         | Product website on `SITE_ORIGIN` (needs `.env`, see "Product website")         |
| `pnpm dev:api`          | API on `API_ORIGIN` (needs `.env`, see "API")                                  |
| `pnpm ui:preview`       | Component preview of `packages/ui` on localhost:5180 (needs `.env`)            |
| `pnpm ui:tokens`        | Regenerate `packages/ui/src/styles/tokens.css` from the tokens                 |
| `pnpm brand:assets`     | Regenerate favicons, app icons and the social image in `assets/brand/public/`  |
| `pnpm admin:grant`      | Make an account an admin: `pnpm admin:grant <username>` (see "Administration") |
| `pnpm admin:revoke`     | Take the admin role away again: `pnpm admin:revoke <username>`                 |

## End-to-end tests

Playwright drives real browsers through the web app: sign-up, sign-in and sign-out, error
states, account mails, a run without JavaScript, the layout at 320 px and touch targets. Every test runs on
three devices: an iPhone (WebKit), a Pixel (Chromium) and a desktop (Chromium). Each test
fails on Content Security Policy violations and uncaught errors in the page.

The tests start their own environment and never touch `.env` or the local database:
PostgreSQL and Valkey in containers (Testcontainers, so Docker must be running) and the
production build of the app on `http://app.e2e.localhost:5190`. Each test sends its own
`X-Forwarded-For` address, so the rate limits stay active without tests blocking each other.
Mails are written to `apps/web/e2e/.mail/` (`MAIL_PROVIDER=file`), where the tests read them.

```sh
pnpm --filter @kandlink/web exec playwright install chromium webkit   # once per version
pnpm test:e2e
pnpm --filter @kandlink/web exec playwright show-report               # after a failure
```

Failed tests keep a trace and a screenshot in `apps/web/test-results/`.

The website has its own Playwright tests (`apps/site/e2e/`), which `pnpm test:e2e` runs after
the web app's: start page (also at 320 px and the hand-over of the long URL with and without
JavaScript), legal pages, the language and theme switchers (also without JavaScript) and the
404 page, on the same three devices. They need no Docker and start the
website's production build on `http://e2e.localhost:5195`. Their report and failure traces
are in `apps/site/playwright-report/` and `apps/site/test-results/`.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request:

- **verify:** the `pnpm verify` checks, plus the integration tests against PostgreSQL and
  Valkey containers before the build
- **windows:** typecheck, unit tests and build on Windows, checked out into a path with a
  space, so POSIX-only path handling fails in CI instead of on a local machine
- **e2e:** the Playwright tests on all three devices; the HTML report is kept as an
  artifact for 7 days
- **audit:** `pnpm audit` fails on advisories of moderate severity or higher
- **actionlint:** checks all workflows for syntax and configuration errors (including
  shellcheck for `run:` scripts)

All actions are pinned to commit SHAs. Dependabot (`.github/dependabot.yml`) opens grouped
weekly update PRs for npm packages and GitHub Actions.

## Conventions

- TypeScript `strict` with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
- No `any`, no type assertions without a justified `eslint-disable` comment.
- Every `eslint-disable` comment must state its reason (`-- because ...`).
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/).

## Translations

All UI texts, emails and error messages live in `packages/i18n/src/messages`. English
(`en.ts`) is the source catalog: it defines every key and every `{placeholder}`. German
(`de.ts`) must match its shape (`satisfies CatalogShape<typeof en>`), so a missing or an
unknown key is a type error. Tests also check that placeholders and plural forms match.

- Add a key to `en.ts` first, then to every other catalog.
- `t('namespace.key', { name })` takes exactly the placeholders of the message.
- Numbers that change the wording use `plural({ one, other })` and the `{count}` parameter.
- Messages are plain text; braces are reserved for placeholders.

Language and theme are stored in the `lang` and `theme` cookies on the parent domain
(`preferenceCookieDomain`). Without a language cookie, `Accept-Language` decides between the
supported languages, with English as the fallback. The theme defaults to `system`, which follows
the device setting (`prefers-color-scheme`); `dark` and `light` override it.

## Design

See [docs/design.md](docs/design.md).

## Security

See [SECURITY.md](SECURITY.md).

## License

Proprietary. See [LICENSE](LICENSE).
