# Security Policy

## Reporting a vulnerability

Please report security issues privately and never through public issues.

- Contact: `SECURITY_CONTACT_EMAIL` _(placeholder, to be completed by the operator)_
- Include a description, the affected component, and steps to reproduce.
- You will receive an acknowledgement within 72 hours.

Please give us reasonable time to fix the issue before any public disclosure.

## Supported versions

Only the latest deployed version of the `main` branch receives security fixes.

## Security measures

This section is extended in every step that adds a security-relevant feature and is
finalized in the last project step. It will document, mapped to OWASP ASVS:

- Authentication, password hashing and session management
- CSRF protection, security headers and Content Security Policy
- Rate limiting and brute-force protection
- Authorization checks and their test coverage
- Handling of secrets, tokens and API keys
- Logging and redaction of sensitive data
- Privacy-friendly analytics and data retention
- Dependency management and supply-chain controls
- Abuse prevention

### Configuration and secrets (in place)

- All configuration comes from environment variables, validated with Zod at startup. An
  invalid configuration stops the process; error messages name variables, never values.
- `.env` files are git-ignored; `.env.example` contains no secrets.
- Origins must use https in production.

### Database (in place)

- PostgreSQL and Valkey ports are bound to `127.0.0.1` in local development.
- Two roles: the owner role runs migrations and provisioning only; the apps connect with a
  role that can only read and write rows (no DDL, no `TRUNCATE`, no access to the
  migration history). Provisioning refuses an app role with elevated attributes.
- The redirect service has a third role (`kandlink_redirect`) that may only `SELECT` the
  columns `id`, `code`, `target_url`, `status`, `expires_at` and `blocked_at` of `links`
  (not the reason of a block), the column `domain` of `blocked_domains` (not who listed it
  or why) and `INSERT`
  clicks: no owner, no title, no other table, no reading, changing or deleting clicks.
  Provisioning revokes every other privilege on each run, so the role always has exactly
  these rights. Covered by integration tests.
- The API has a fourth role (`kandlink_api`) with only what it serves: see "API".
- Migrations run explicitly with an advisory lock, never implicitly on app start.
- A statement timeout limits runaway queries.
- Session IDs, email tokens and API keys are stored only as SHA-256 digests, passwords
  only as Argon2id hashes. A database leak therefore exposes no usable credentials.
- Click data contains no IP addresses (only a daily-salted visitor hash) and only the
  host name of the referrer.
- Check constraints enforce formats (user names, short codes, http(s)-only target URLs)
  as a last line of defense behind the domain layer. Deleting an account cascades to all
  of its data.

### Accounts and sessions (in place)

- **Passwords:** Argon2id from `node:crypto` (OpenSSL) with the OWASP parameters
  m = 19 MiB, t = 2, p = 1, a 16-byte random salt and a 32-byte hash, stored as a PHC
  string. Hashes with outdated parameters are replaced at the next successful sign-in.
  Stored values that are not valid Argon2id hashes, or whose parameters exceed safe
  limits, never match. Passwords are compared in constant time.
- **Password rules:** 12 to 256 characters after Unicode NFKC normalization (counted in
  code points), no composition rules, as in NIST SP 800-63B. The upper limit only keeps
  oversized inputs from wasting CPU time.
- **Breached passwords:** checked at sign-up against Have I Been Pwned "Pwned Passwords"
  with k-anonymity: only the first 5 hex characters of the SHA-1 leave the server, and the
  response is padded. The check can be switched off (`PASSWORD_BREACH_CHECK=off`) and fails
  open after 2 seconds with a logged warning, so an outage of the service never blocks
  sign-ups.
- **Usernames:** `^[a-z0-9_-]{3,30}$`, stored in lower case; reserved names (service paths,
  roles, mail names) and the configured brand names are refused. Email addresses are
  unique regardless of case (`citext`).
- **No account enumeration:** sign-up answers a taken address exactly like a new one, and
  hashes the password in both cases, so neither the response nor its timing differs. A
  taken username is shown openly (it cannot be avoided for a chosen, unique name and is
  not secret). Sign-in gives one result for unknown accounts and wrong passwords, and
  runs a full Argon2 verification for unknown accounts as well.
- **Sessions:** a random 256-bit token in the cookie, only its SHA-256 digest in the
  database. Sessions end after 7 days without use and after 30 days in any case; activity
  is recorded at most every 5 minutes. Signing in ends the session the visitor had before
  (no fixation). All sessions of a user can be ended at once, which password changes use.
  Expired sessions are deleted when they are presented, the rest by the daily cleanup
  (see "Cleanup").
- **Session cookie (web app):** `__Host-session` over https (Secure, host-only, `Path=/`,
  HttpOnly, SameSite=Lax), with the absolute expiry of the session. Unknown or expired
  session cookies are removed. Signing out deletes the session on the server and the
  cookie; it is a form submission (POST with CSRF token), never a link.
- **Pages of signed-in users** are sent with `Cache-Control: no-store`, so neither shared
  caches nor the browser history cache keep them after signing out.
- **No automatic sign-in after sign-up:** the sign-up page always ends on the same
  "check your inbox" page, so it reveals nothing about the address. Instead, the owner of
  a taken address gets a notice by mail (at most one per 6 hours, see "Email").
- **Email confirmation:** every new account gets a link that confirms its address. The
  token (256 random bits) is created only when the mail is sent, so it exists nowhere but
  in the mail; the database keeps its SHA-256 digest. A link works once and for 24 hours;
  a newer mail removes the links of older ones (retries of the same mail keep theirs, in
  case an earlier attempt was delivered). Using a link confirms the address and removes the
  other links in one statement, so two concurrent uses cannot both succeed. Opening the
  link only shows a button, so mail scanners and link previews cannot use it up; the token
  is sent in the form body, never in a URL the app requests. Opening the link looks the
  token up read-only, so a link that no longer works says so at once; the form submission
  checks it again when using it. Unknown, used, replaced and expired links get the same
  answer, on opening and on submitting. Signed-in users with an unconfirmed address can
  request a new link (limited per recipient, see "Rate limiting"); the answer is always
  the same.
- **Password reset:** the "forgot password" form takes only an email address and answers
  every valid address with the same page after the same work (one lookup, and a row in
  the outbox only when an account exists), so it reveals nothing about accounts. Requests
  are limited per client address (5 per hour, 503 while Valkey is down) and the links per
  recipient (3 per hour). The link works like the confirmation link: token created when
  the mail is sent, only its SHA-256 digest stored, single use, 30 minutes, a newer mail
  replaces older links, opening it changes nothing and the token travels in the form body.
  A dead link fails before the new password is checked or hashed. Submitting a valid new
  password (same rules as sign-up, including the breach check) uses the token, sets the
  password, confirms the address (the link could only come from that inbox), removes the
  other reset and confirmation links and ends every session of the account, in one
  statement. Nobody is signed in by the reset: the visitor signs in again with the new
  password. The owner then gets a "password changed" notice with a link to reset again.
- **Password change (account settings):** needs the current password; the new one follows
  the rules of sign-up, including the breach check. Attempts are limited per account (see
  "Rate limiting") and counted before the current password is checked, so a session left
  open cannot be used to guess it faster than signing in allows. Setting the new hash and
  ending every session of the account happen in one transaction; the person who changed it
  then gets a new session (new token and cookie), so an old session cookie is worthless.
  The owner gets the "password changed" notice. A wrong current password is logged with the
  user ID only.
- **Signed-in devices:** the account lists its own active sessions with a coarse device
  label (browser and operating system, derived when signing in), sign-in time and last
  activity. Neither session IDs nor their digests reach the page: each session is named by
  a handle, the first 128 bits of SHA-256 over a fixed prefix and the session ID, which
  cannot be turned back into a session. Ending a session looks the handle up among the
  user's own active sessions only, so a handle of someone else's session, of the current
  session or an unknown one ends nothing and gets the same answer. "Sign out all other
  devices" ends every session of the user but the current one.
- **Email address change:** needs the current password (limited per account, like the
  password change) and is confirmed by both addresses in turn. First the current address
  gets a link; only after it agrees does the new address get one, and only that second
  link changes the address. A session left open is therefore not enough to move the
  account to another inbox. An account whose address was never confirmed skips the first
  step, since that address proves nothing. Each link is a 256-bit token, created when the
  mail is sent, stored as a SHA-256 digest, single use, valid for 24 hours, and bound to
  the pending change and its new address: a new request or a cancellation kills all its
  links. Opening a link only shows a button (mail scanners), and no sign-in is needed (the
  link proves access to the inbox). The answer never reveals whether another account uses
  the new address: that owner gets a notice that names no account instead of a link, and
  the change cannot complete. If another account takes the address before the last link
  is used, the unique index refuses it and the change is dropped. On completion, the
  address counts as confirmed, the user's other reset, confirmation and change links are
  removed, and the previous address gets a notice. At most one change per account is
  pending; it lives in `pending_email_changes`, not in the outbox.
- **Username change:** no password needed (the name gives no access), rules as at
  sign-up, the old name is free at once, limited per account; the unique index decides
  between two accounts that want the same name.
- **Data export:** `/account` offers the account's data as a JSON file: the account
  (username, address, confirmation and creation time, a pending email change), every link
  with its statistics per UTC day (clicks, unique visitors and the breakdowns by referrer,
  country, device, browser and system, from raw clicks and daily aggregates of one
  snapshot), the signed-in devices as the device page lists them, and every API key
  (also revoked ones) with name, visible prefix, access and times. Left out on
  purpose: the password hash, digests of tokens, sessions and keys, session IDs and
  handles, visitor hashes and single raw clicks. The download is a POST with the CSRF
  token (a link cannot trigger it from another site), needs no password, is limited per
  account and sent with `Cache-Control: no-store`. Only the signed-in account's own data
  is read; the export is logged with the user ID and the number of links.
- **Account deletion:** `/account/delete` needs the password and the username typed by
  hand; both are checked in every case, and a failed attempt counts against a limit per
  account like a password change, so a session left open cannot be used to guess the
  password faster than signing in allows. The deletion is immediate and final and happens
  in one transaction: it locks the account row (a link created for it meanwhile waits and
  then fails), retires the codes of all its links in `retired_codes` under the same code
  locks as a single link deletion, deletes the account with everything that belongs to it
  (links, clicks, statistics, sessions, tokens, API keys, a pending email change, queued
  mails) and queues the `account_deleted` notice. Nothing remains that names the account;
  the notice row keeps only the address it goes to until it is sent. The deleted codes are
  removed from the redirect cache right after, so they stop forwarding at once. The visitor's
  cookie is removed and the sign-in page says what happened. Successful and refused
  deletions are logged with the user ID only.
- **API keys:** `/account/api-keys` creates and revokes personal keys for the public API.
  Only an account with a confirmed email address can create one (403 otherwise), since a
  key outlives the session that made it. A key has the form `<prefix>_<id>_<secret>`: the
  prefix comes from `BRAND_API_KEY_PREFIX` (2 to 8 lower-case letters, validated at
  startup) so secret scanners can recognize leaked keys, the 8-character id is unique and
  stored in plain text to show which key is which, and the 32-character secret (about 186
  bits from the code alphabet, `crypto.randomInt`) is never stored. The database keeps
  only the SHA-256 digest of the whole key. The key is shown once, in the response to the
  form (`Cache-Control: no-store`); a reload or a later visit shows only the id. Access is
  either read only or read and write (write includes read), read only by default. An
  account has at most 10 active keys; the limit is checked under a lock on the account
  row, so parallel requests cannot pass it. Keys do not expire; a revoked key stays
  revoked and is listed no more. Every new key sends a notice to the account's address
  with a link to the key page, so a key created from a session left open does not go
  unnoticed. Only the account's own keys are listed and revoked; a foreign or unknown id
  gives the same "not found" answer. Creating and revoking keys is logged with the user ID
  and key ID only, never the key.
- **Redirect after sign-in** only to paths of the app itself (`/…`, never `//…`, `/\…` or
  absolute URLs).
- **Logs:** sign-ins, sign-outs, created accounts, password resets and changes, ended
  sessions, username changes, the steps of email changes, created and revoked API keys,
  data exports and account deletions are logged with the user ID; failed sign-ins and reset requests with the truncated client address only. Email addresses, usernames entered at
  sign-in and passwords are never logged.
- **Cleanup:** `pnpm jobs:cleanup` runs once a day as the app role and deletes email
  changes that were not confirmed in time together with their links, sessions that
  expired or were idle longer than the idle timeout (7 days), email links that expired or
  were used, and abuse reports resolved more than 90 days ago. It deletes in batches of
  1,000 rows and skips rows locked by a request or by another run (`FOR UPDATE SKIP
LOCKED`), checking the condition again when it deletes, so overlapping runs are safe and
  never block sign-ins. It logs only the number of deleted rows per kind.

### Logging (in place)

- Structured JSON logs (pino) through `@kandlink/logger`.
- Every log object, child logger binding and message is redacted automatically:
  passwords, tokens, API keys, secrets, cookies, sessions and CSRF values are replaced,
  IP addresses are truncated (IPv4 /24, IPv6 /48) and email addresses are removed.

### HTTP security headers (in place, web app)

- A root middleware sets the headers on every response of the app: documents, data
  requests, redirects, resources and 404s (a catch-all route makes sure every URL passes
  through it).
- Content Security Policy without `unsafe-inline` or `unsafe-eval`: `default-src 'self'`,
  scripts only from the own origin and with a fresh 128-bit nonce per request (added by
  React and React Router to every script they render), `style-src 'self'`,
  `frame-ancestors 'none'`, `base-uri 'none'`, `object-src 'none'`, `form-action 'self'`,
  `upgrade-insecure-requests` over https. UI components never render `style` attributes;
  a test enforces this.
- Only under the Vite dev server, injected `<style>` elements and the hot reload WebSocket
  are allowed. Production builds never relax the policy.
- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` over https
  (preload list submission is a manual step for the operator).
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`
  (target URLs never see app paths), `Permissions-Policy` denying unused features,
  `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy: same-origin`.
- Documents are sent with `Cache-Control: private, no-cache`: they depend on cookies and
  carry a one-time nonce, so shared caches must not store them. Pages of signed-in users
  get `no-store`.

### HTTP server (in place, web app)

- Request URLs are always built from `APP_ORIGIN`; the `Host` and `X-Forwarded-Host`
  headers are ignored, so they cannot poison links, redirects or origin checks.
- The client address comes from the TCP connection, or, behind `TRUST_PROXY_HOPS` reverse
  proxies, from the `X-Forwarded-For` entry the outermost trusted proxy appended. Entries
  sent by the client are never used. The address is only logged truncated.
- Request bodies above 64 KiB are refused with 413 before they are read; bodies without a
  declared length get 411.
- Static files are served from memory, from a list built at startup: only files of the
  client build with known types, matched by exact path (no traversal, no hidden files).
  Hashed assets are cached as immutable.
- Every response gets the security headers, including static files and plain error
  responses produced below the app; those get `default-src 'none'` as their policy.

### CSRF protection (in place, web app)

Two independent layers for every request that is not GET, HEAD or OPTIONS, both enforced by
a root middleware, so no action can opt out:

- **Origin:** `Sec-Fetch-Site` must be `same-origin` and `Origin` must equal `APP_ORIGIN`
  (configured, not taken from the request). React Router additionally refuses actions whose
  `Origin` does not match the request URL before any middleware runs. Requests without
  either header (non-browser clients) depend on the token alone.
- **Token (signed double-submit):** the app sets a random 256-bit seed in a browser-session
  cookie (`__Host-csrf` over https: Secure, host-only, `Path=/`, HttpOnly, SameSite=Lax).
  Every form carries `HMAC-SHA256(CSRF_SECRET, seed)` in a hidden field, and the server
  compares it in constant time. Without the secret, a planted cookie cannot be paired with
  a valid token. The token is additionally bound to the login session (the digest of the
  session token is part of the signed value), so a token from before signing in, or from
  another session, is refused.
- Forms work without JavaScript; React Router's background submissions send the same field.
- Rejections answer with the 403 error page and are logged as warnings with method, path
  and reason only, never the token or the cookie.
- `CSRF_SECRET` is validated at startup (at least 32 characters; production refuses the
  `change-me` placeholder).

### Rate limiting (in place, web app, redirect service and API)

- Counters live in Valkey (`@kandlink/rate-limit`), so limits hold across app instances and
  restarts. A sliding window (current and previous fixed window, weighted) is checked and
  incremented atomically in one Lua script; refused requests are not counted.
- Keys contain the rule name and an HMAC-SHA256 of the subject (the client address) under
  `RATE_LIMIT_KEY_SECRET`, never the address itself, and expire after two windows. A plain
  hash would not protect IPv4 addresses, because all of them can be hashed in seconds;
  without the key, a copy of the Valkey data cannot be mapped back to addresses. The key is
  validated at startup (at least 32 characters; production refuses the `change-me`
  placeholder).
- Every rule declares what happens when Valkey is unreachable. Commands time out after
  250 ms and are not queued while the connection is down, so an outage never blocks
  requests:
  - `allow` for general endpoints, so an outage does not take the site down.
  - `deny` with 503 for endpoints where unlimited attempts are a security risk (sign-in,
    sign-up, password reset requests, password and account changes, data export, account
    deletion, link and API key creation).
- Current rules:
  - all web app form submissions (`web-mutation`): 60 per minute per client address,
    `allow` on outage. GET requests are not limited here.
  - sign-in per client address (`sign-in-ip`): 20 per 15 minutes, `deny` on outage.
  - sign-in per entered account (`sign-in-account`, email address in lower case or
    username): 10 per 15 minutes, `deny` on outage. Counted whether the account exists or
    not, so the limit reveals nothing either. The subject is pseudonymized like addresses.
  - sign-up per client address (`sign-up-ip`): 5 per hour, `deny` on outage.
  - password reset requests per client address (`password-reset-ip`): 5 per hour, `deny`
    on outage. Counted for every request with a valid address, known or not.
  - password changes per account (`password-change-account`, the user ID): 10 per 15
    minutes, like sign-in per account, `deny` on outage. Every attempt with both fields
    filled counts, so wrong current passwords use up the budget.
  - email change requests per account (`email-change-account`, the user ID): 5 per hour,
    `deny` on outage; counted like password changes. Username changes per account
    (`username-change-account`): 10 per hour, `deny` on outage.
  - data exports per account (`data-export-account`): 5 per hour, `deny` on outage.
  - API key creation per account (`api-key-create-account`): 10 per hour, `deny` on
    outage. Counted for every attempt with a name, so refused attempts count too.
  - account deletion attempts per account (`account-delete-account`): 10 per 15 minutes,
    `deny` on outage; counted like password changes, so wrong passwords use up the budget.
  - link creation per account (`link-create-account`, the user ID): 50 attempts per hour,
    `deny` on outage. Counted before the input is checked, so invalid attempts count too.
    Dashboard and API count into the same budget (same rule, same key prefix).
  - short link requests per client address in the redirect service (`redirect-ip`, own
    key prefix): 120 per minute, `allow` on outage, so an outage never breaks short links.
    Only requests for valid codes are counted.
  - API requests per key (`api-key`, own key prefix `api`): 120 per minute, `allow` on
    outage.
  - API requests with an invalid key per client address (`api-auth-failure-ip`): 30 per
    minute. Checked without counting before a key is looked up and counted only when the
    key is refused, so a blocked address gets 429 even for a valid key and guessing cannot
    go on. `allow` on outage: keys cannot be guessed (about 186 random bits), the limit
    spares the database.
  - account mails per recipient address, whoever triggers them and from wherever, checked
    by the mail worker, not the request (see "Email"): 1 "account already exists" notice
    per 6 hours (`mail-account-exists`), 3 confirmation links per hour
    (`mail-email-verification`), 3 reset links per hour (`mail-password-reset`), 3
    "password changed" notices per hour (`mail-password-changed`), 3 email change links
    per hour to the current and to the new address each (`mail-email-change-old`,
    `mail-email-change-new`), 1 "address already in use" notice per 6 hours
    (`mail-email-change-taken`), 3 "address changed" notices per hour
    (`mail-email-changed`), 5 "new API key" notices per hour (`mail-api-key-created`) and
    3 "account deleted" notices per hour (`mail-account-deleted`).
- Limited requests get 429, unavailable ones 503, both with `Retry-After` and the
  translated error page. They are logged as warnings with method, path, truncated address
  and rule; Valkey connection errors are logged at most once per minute.

### Email (in place, web app)

- **Outbox instead of sending in the request:** a request only inserts a row into
  `mail_outbox`, in the same way for every outcome, so the response time never depends on
  the mail provider and reveals nothing (a taken address costs the same as a new one). A
  background worker in the web app delivers the rows; several instances can run side by
  side, because rows are claimed with `FOR UPDATE SKIP LOCKED` and a lease.
- **Nothing sensitive in the outbox:** rows hold the kind of mail, the user ID and the
  language. The address is read from the account (or, for the new address of an email
  change, from the pending change) when the mail is sent, and links with tokens are
  created at that moment, so no content or token is ever stored there. The one exception
  are the notices to an address the account no longer has: the previous address after an
  email change, and the last address after the account was deleted. Those rows keep the
  address (`recipient`, allowed for these two kinds only by a check constraint) until the
  mail is sent or given up. The deletion notice is the only row without an account (another
  check constraint), so it survives the deletion; every other row is deleted with its
  account.
  Mails that are no longer needed (e.g. a confirmation link for an address that was
  confirmed meanwhile) are dropped. Sent and abandoned rows are deleted; deleting an account deletes its
  rows.
- **Per-recipient limits:** account mails are limited per recipient address,
  independently of the client address, so nobody can flood an inbox through the forms.
  Mails over the limit are dropped silently: the form's answer never changes. Each mail is
  counted once, also when it is retried. While Valkey is unreachable, mails stay in the
  outbox and are tried again later instead of being sent without a limit.
- **Retries:** temporary failures (network, provider outage, rate limits, a wrong API key
  that an operator can fix) are retried with exponential backoff (1 minute doubling to at
  most 1 hour, 8 attempts, about 4 hours). Errors that can never succeed (an invalid
  message) are not retried. The outbox ID is sent as Resend's idempotency key, so a retry
  after a lost response never delivers a mail twice.
- **Configuration:** `MAIL_PROVIDER=resend` needs `RESEND_API_KEY`, which is validated at
  startup (format `re_…`; production refuses the placeholder). `MAIL_PROVIDER=file` writes
  mails to disk for local development and is refused in production. The key never
  appears in logs or error messages.
- **Logs** of mail delivery contain the mail ID, its kind and the user ID only, never the
  address, the subject or the content.
- **Templates** escape every inserted value (usernames cannot inject markup) and accept
  only http(s) links. Every mail has an HTML and a plain-text version.
- **Domain authentication** (SPF, DKIM, DMARC) for the sending domain: see
  [docs/email.md](docs/email.md).

### Links (in place)

- **Target URLs are never fetched:** the server only parses and checks them, so creating
  a link opens no SSRF surface.
- **Target URL rules:** `http` or `https` only, at most 2048 characters, no user name or
  password in the URL, and a public host name (at least two labels and an alphabetic or
  `xn--` top-level domain). IP addresses and single-label hosts such as `localhost` are
  rejected. Input without a scheme gets `https://`.
- **No redirect loops:** links to the own domains (site, `www`, app, API, short links)
  are rejected.
- **Blocklist:** host names from `LINK_BLOCKED_DOMAINS` (validated at startup) and the
  domains admins listed in `blocked_domains` are rejected together with all of their
  subdomains. The same lists also stop existing links (see "Moderation").
- **Short codes:** 7 characters from `crypto.randomInt` over a 57-character alphabet
  without look-alikes (`0 O 1 l I`). Uniqueness is enforced by a unique index; on a
  collision a new code is drawn, up to 5 times.
- **Aliases:** 3 to 50 characters of `a-z`, `0-9` and `-`, stored in lower case; service
  paths and brand names are reserved.
- **Codes are never reused:** deleting a link moves its code to `retired_codes`, and
  retired codes count as taken. Create and delete take the same transaction-scoped
  advisory lock per code, so a deletion racing a creation cannot hand out the same code.
  Clicks are deleted with their link.
- **Authorization:** every read, change and deletion is scoped to the signed-in user in
  the SQL query itself. A link of another user behaves exactly like a missing one (not
  found), so link IDs cannot be probed. Covered by unit and integration tests.
- **Verified email required:** only accounts with a confirmed address can create links;
  the web app shows them the confirmation notice instead of the form and answers a sent
  form with 403.
- **Dashboard list:** search, filter, sorting and pages run as one owner-scoped query; the
  search term is bound as a parameter with `LIKE` wildcards escaped, and invalid list options
  fall back to the defaults. Searching for another user's code finds nothing. Covered by
  unit, integration and server-side tests.
- **Web app:** every link page (`/links/:id`, `/edit`, `/delete`, `/qr.svg`, `/stats`)
  loads the link through the owner-scoped service, so a foreign, unknown or malformed ID
  gives the same 404 page. Deleting asks for the exact code. Target URLs are shown as text, never rendered as
  markup, and links in the pages point only to the own short link host. Covered by
  server-side tests (`apps/web/test/links.test.ts`) and end-to-end tests.
- **Statistics:** the statistics service loads the link through the owner-scoped link
  service before it reads any click, so the numbers of a foreign link are never queried;
  the page answers 404 like for a missing link. The statistics only show what is stored
  (counts per hour, day, referrer host, country, device class, browser and system), never
  single clicks. Covered by unit and server-side tests for every time range.
- **Statistics overview:** the overview (`/stats`) reads clicks only of links whose
  `user_id` is the signed-in user, in the same query that sums them, and lists the most
  clicked of those links only. Covered by unit, integration and server-side tests with a
  second account.

### Moderation (in place)

- **Admin role:** given and taken only with `pnpm admin:grant` and `pnpm admin:revoke` on
  the command line; nothing in the app or the API can change a role. Every request reads
  the role from the database, so a revoked admin loses access at once.
- **Admin area:** `/admin` checks the role on the server in the loader and in the action.
  For every other account it answers the same 404 as an unknown page, so it does not show
  that the area exists. Its forms carry the CSRF token like all others.
- **Blocking:** a block sets `blocked_at` and a reason in one conditional update, so two
  admins acting at once change the link only once. A blocked link stops redirecting at
  once (the cached copy is dropped; cache entries have a new key version, so no entry
  without the block field is ever read). The account it belongs to can still see and
  delete it, but every change is refused in the service and in the SQL query itself, in
  the dashboard and in the API (409 `link_blocked`).
- **Moderation log:** every block and unblock is stored in `link_moderation_events` with
  admin, action, reason and an optional note of at most 1000 characters. The note is
  internal: it is never shown to the account or sent in a mail. The log outlives a deleted
  link or admin account (the reference is set to `NULL`, the code is kept).
- **Mails:** the account gets a mail when its link is blocked or unblocked, with the reason
  category only, never a note or who reported it. At most 20 such mails per hour and
  account. The mail is built at sending time from the current state of the link, so a
  deleted link or a block that was lifted in the meantime sends nothing stale.
- **Logs:** blocks and unblocks are logged with admin ID, link ID and reason; never the
  note, the target or the owner's address.
- **Abuse reports:** the form at `/report` needs no account and has no email field. A
  report stores the link, the category and the optional description (at most 1000
  characters), nothing about who sent it: no account, no address, no IP. Only reports about
  an existing link are stored, but every well-formed report gets the same thanks, so the
  form does not tell which codes exist. Input errors are answered before any limit counts.
  Then: 5 reports per hour and client address (429 when used up, 503 without Valkey), and
  quietly 1 per day per address and link and 50 per day per link (further ones are thanked
  for but not stored). A hidden field that only bots fill in drops the report the same
  quiet way. The form carries the CSRF token like all others; the code from `?code=` goes
  back into the page only when it can be a short code.
- **Reports for admins:** `/admin/reports` is checked like `/admin` (404 for everyone
  else). The description is shown as text, never as markup. Reports outlive a deleted link
  or admin account (the reference is set to `NULL`, the code is kept). Neither the redirect
  nor the API role can read them. Resolved reports are deleted 90 days after they were
  resolved (see "Cleanup"); open ones stay until an admin resolves them.
- **Mail about reports:** with `ABUSE_REPORT_EMAIL` set, every stored report sends a short
  mail to that address with the short link and the category, never the description. At most
  20 per hour; further ones are dropped, the reports stay in the admin area. The address is
  read from the configuration when the mail is sent, not stored with it. Reports are logged
  with code, category and outcome and the truncated client address, never the description.
- **Blocked domains:** `/admin/domains` is checked like `/admin` (404 for everyone else),
  removing an entry asks first. A domain is stored the way the `URL` parser writes hosts
  (lower case, punycode, no trailing dot), checked again by the table; single names, IP
  addresses and the own domains (and the domains above them) are refused, and the list
  holds at most 10,000 entries. An entry blocks no link by itself: every read works out
  whether a link's target host or a domain above it is listed (configured or stored), so
  the dashboard, the API and the admin area show such links as blocked and refuse every
  change but deletion, and removing the entry lifts that at once. The redirect service
  keeps the whole list in memory and reads it every 60 seconds, after its link cache, so
  cached links stop too; when the database cannot be read it keeps the last list (at start:
  the configured one) and logs a warning. The note is internal and never logged; adding
  and removing are logged with admin ID, domain and reason.

### Product website (in place)

- Same server foundation as the web app (`@kandlink/server/http` and `/react-router`):
  request URLs built from `SITE_ORIGIN`, the strict nonce-based Content Security Policy and
  security headers on every response, a body limit (4 KiB), static files from memory only.
- No database, no Valkey, no sessions, no secrets. The only cookies are the language and
  theme preferences, set only when a visitor changes them.
- **Cross-site request forgery:** the only state-changing requests are the language and
  theme switchers, which set a preference cookie and nothing else. A root middleware
  refuses every request that is not GET, HEAD or OPTIONS unless `Sec-Fetch-Site` is
  `same-origin` and `Origin` equals `SITE_ORIGIN`; unlike the web app, a request with
  neither header is refused too (403), because no token backs the check up. React Router
  itself refuses a foreign `Origin` (400). Refusals are logged as warnings with method, path
  and reason.
- Return paths of the switchers are limited to the website's own paths (no open redirect).
- **Start page form:** a plain GET form sends the long URL to `APP_ORIGIN/links/new?url=…`,
  so `form-action` allows `APP_ORIGIN` besides `'self'`. The website never reads or stores
  the URL. The web app only uses it as the default value of the URL field (trimmed, dropped
  above 2048 characters, escaped by React); nothing is created before the signed-in user
  submits the form, which runs the usual CSRF, rate limit and URL checks. The app logs paths
  without query strings, so the URL does not end up in its logs.
- Canonical and social links are built from `SITE_ORIGIN`, never from the request.
- The legal pages credit DB-IP, as the licence of the country database requires.

### Redirect service (in place)

- A plain `node:http` server with a fixed set of routes: `GET`/`HEAD /<code>`, `/` (to the
  product website), the hashed stylesheet and fonts of the error pages and the favicons,
  all served from memory. Everything else is 404, other methods get 405. Request bodies
  are never read, and request targets that are not a path (absolute URLs, `//`, longer
  than 2048 characters) are treated as not found.
- Paths that cannot be a short code are answered without a database or cache lookup and
  without echoing the input.
- **No SSRF:** the service never fetches target URLs; it only sends them as `Location`.
- **Redirects:** 302 with `Cache-Control: private, max-age=0`, so shared caches never store
  them and changes and deletions apply at once. No `Referrer-Policy` on redirects: the page
  that holds the short link decides what its target sees.
- **Error pages:** 404 for unknown and paused links (a paused link may come back), 410 for
  expired and blocked ones (a neutral notice that names neither reason nor target), 429 and 503 with `Retry-After`. No scripts, no forms, no cookies; content
  is built with an escaping template tag. CSP `default-src 'none'` with only `style-src`,
  `font-src` and `img-src 'self'`, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`,
  `Cache-Control: no-store`, `noindex`.
- Every response gets `nosniff`, `X-Frame-Options: DENY`, `Permissions-Policy`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` and, over https, HSTS.
- **Cache:** links are cached in Valkey for 5 minutes, unknown codes for 1 minute, with
  only the fields a redirect needs. The web app deletes the entry after every create,
  change and delete; if that fails, the change still applies after the entry expires.
  Entries that do not match the expected shape count as a miss. When Valkey is down the
  service answers from the database.
- The client address is resolved like in the web app (`TRUST_PROXY_HOPS`) and used only
  for the rate limit (pseudonymized) and the visitor hash. It is never stored or logged in
  full.

### API (in place)

- A Hono server (`apps/api`) on `API_ORIGIN` with the routes under `/v1`; everything else
  is a 404, other methods on a known path get 405 with `Allow`. All answers, errors
  included, are JSON (`application/problem+json` for errors, RFC 9457) with
  `Cache-Control: no-store`, `nosniff`, `X-Frame-Options: DENY`, a CSP of
  `default-src 'none'`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy:
same-origin` and, over https, HSTS. Errors never contain internal details.
- **No CORS:** the API sends no `Access-Control-*` header, also not on preflight
  requests, so no web page of another origin can read its answers. Keys are sent only as
  `Authorization: Bearer`, never in cookies or URLs, so there is no CSRF surface.
- **Keys:** a value that does not have the form of a key is refused without a database
  lookup. Otherwise the SHA-256 digest of the whole key is looked up among the keys that
  are not revoked; a revoked key fails at once. Missing, malformed, unknown and revoked
  keys all get the same 401 with `WWW-Authenticate: Bearer`. A key acts with exactly the
  rights of its account, through the same services as the dashboard: a link of another
  account or an unknown ID is a 404, never a 403. Keys without the scope of an endpoint
  get 403 `insufficient_scope`. The time of last use is written at most once a minute per
  key (a conditional update, so several instances write only once).
- **Database role:** the API connects as `kandlink_api` (`API_DATABASE_URL`). It may read
  `id`, `email`, `username`, `role` and `email_verified_at` of `users` (no password hash),
  `id`, `user_id`, `key_hash`, `scopes`, `last_used_at` and `revoked_at` of `api_keys`
  and change only `last_used_at`, create, change and delete links (never their code,
  owner or block, so a key cannot lift a block), read and add `retired_codes` (never remove them), and read `clicks`,
  `link_daily_stats` and `link_daily_breakdowns`, and `domain` of `blocked_domains` (never
  who listed it or why, and never changing the list). Sessions, tokens, pending email
  changes and mails are out of reach. Provisioning revokes every other privilege on each run; integration tests check
  both what the role can and what it cannot do.
- **Input:** query parameters are validated strictly (a parameter given twice or out of
  range is a 400 that names it) instead of falling back to defaults. Bodies are read only
  by `POST` and `PATCH`, only as `application/json` (415 otherwise), at most 16 KB (413,
  checked while reading) and against a strict schema: an unknown field is a 400, never
  ignored. The link rules themselves (target URL, alias, title, expiry) are the dashboard's
  and answer 422 with the field and a stable code.
- **Changes:** creating, changing and deleting need a key with write access. Creating
  needs a confirmed address (403 `email_unverified` otherwise) and counts against the same
  `link-create-account` budget as the dashboard, before the input is checked. Deleted
  codes are retired like in the dashboard, and every change drops the cached redirect at
  once.
- **OpenAPI document:** `GET /v1/openapi.json` is the only endpoint without a key. It
  is built once at startup from the code, holds no account data and no configuration
  beyond the API origin and brand name, and costs no database or Valkey access, so it
  needs no rate limit of its own.
- **Logs:** refused keys with the truncated client address, refused rate limits with
  method, path, truncated address and rule, created, changed and deleted links with user,
  key and link ID; never the key, the `Authorization` header or the content of a link.

### Click statistics (in place)

- **No raw IP addresses are stored.** A click stores the link, the time, the host name of
  the referrer (never path or query), the device class, browser and operating system
  family (no versions), the country and a visitor hash.
- **Country:** looked up in memory by the redirect service from a local copy of the DB-IP
  "IP to Country Lite" database (`GEOIP_DATABASE_PATH`); only the two-letter ISO code is
  kept. No address leaves the process and no external service is asked. Without the
  database file the country stays empty.
- **Visitor hash:** SHA-256 over a random 32-byte salt of the UTC day, the client address
  and the user agent. It only serves to count unique visitors per day. The salt is created
  in Valkey by the first instance that needs it and expires after two days, so hashes
  cannot be recomputed from an address afterwards and do not link visitors across days.
  When Valkey is down, an instance uses its own random salt for the day (unique visitors
  may then be counted once per instance). Salts are never written to the database or logs.
- **Own user agent parser** with a fixed list of families instead of a dependency; user
  agents longer than 512 characters are not parsed.
- **Not counted:** HEAD requests, requests without a user agent, bots, crawlers and link
  preview fetchers (`isbot`), and prefetches (`Sec-Purpose`, `Purpose` or `X-Moz` with
  `prefetch`). Error pages are never counted.
- **Never in the way of a redirect:** clicks are buffered in memory and written in batches
  (every second or at 200 clicks, one statement each). If the database is down they stay
  buffered, up to 10,000; beyond that, clicks are dropped and the number is logged. On
  shutdown (`SIGTERM`/`SIGINT`) the service stops accepting requests and writes the buffer
  first. Clicks of links deleted in the meantime are skipped.
- **Retention:** raw clicks are kept for `CLICK_RETENTION_DAYS` full UTC days before today
  (default 90, 2 to 365). `pnpm jobs:aggregate-clicks` then reduces each older day to
  clicks and unique visitors per link (`link_daily_stats`) and to clicks per referrer host,
  country, device class, browser and operating system (`link_daily_breakdowns`), and
  deletes the raw rows, visitor hashes included. Counting and deleting happen in one
  statement (`DELETE … RETURNING`), so each click is counted exactly once, also when runs
  overlap; a transaction lock lets only one run work at a time. Unique visitors can only be
  counted per day, because the daily salt does not link days.

### Error handling (in place)

- Business logic throws typed domain errors (`@kandlink/core`). `toPublicError` exposes
  only an error code, status and safe details; unexpected errors become a generic
  `internal` error without message, stack or cause.
- Web app: a root error boundary renders designed, translated error pages (404, 429,
  503, other 4xx, 500). They never show messages, stacks or other internals of the error.
  Requests refused before the page loader runs (CSRF, rate limit, invalid forms) carry only
  the visitor's language, theme and the brand name, so the page stays in their language.
- Unexpected errors during loaders, actions and rendering are logged once through the
  redacting logger with the request method and path only; query strings are never logged
  because they can carry user input. Expected responses (404, 400, 405) and requests
  aborted by the client are not logged as errors.

### Supply chain (in place)

- Exact dependency versions and a committed lockfile (`pnpm-lock.yaml`).
- `minimumReleaseAge`: packages published less than 24 hours ago are not installed.
- `strictDepBuilds`: install scripts of dependencies are blocked unless explicitly allowed
  in `pnpm-workspace.yaml`.
- CI runs `pnpm audit` on every push and pull request and fails on moderate or higher advisories.
- GitHub Actions are pinned to full commit SHAs, and workflows run with read-only `contents`
  permission and without persisted Git credentials.
- Workflows are linted with actionlint, installed from its official release and verified
  against a pinned SHA-256 checksum.
- Dependabot opens weekly update PRs for npm packages and GitHub Actions, with a one-day
  cooldown that matches `minimumReleaseAge`.
