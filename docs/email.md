# Email

The web app sends account mails: the link that confirms the address of a new account, the
notice to the owner of an address that someone tried to sign up with again, the link that
resets a forgotten password and the notice that the password was changed. This page covers how mails are sent, how to work with them locally and how to set
up the sending domain.

## How mails are sent

```text
request ──insert──▶ mail_outbox (PostgreSQL) ◀──claim── worker (web app) ──▶ Resend
```

1. A request only inserts a row into `mail_outbox`: the kind of mail, the user ID and the
   language of the page. It never waits for the provider.
2. A worker inside the web app process claims due rows (`FOR UPDATE SKIP LOCKED` plus a
   lease of 2 minutes, so several app instances never send the same mail), reads the
   address from the account (mails to the new address of an email change read it from
   the pending change; the notices to the previous address and after a deletion keep it in the row), renders the template and hands the mail to the provider. A
   request that queued a mail wakes the worker of its process; otherwise it checks the
   outbox every 5 seconds.
3. Sent mails are deleted from the outbox. Temporary failures are retried with
   exponential backoff (1 minute, doubling, at most 1 hour between attempts, 8 attempts in
   all). Mails that can never be sent are dropped and logged as errors.

Before the first attempt, the worker checks the per-recipient limit in Valkey:

| Mail                                      | Limit per recipient address |
| ----------------------------------------- | --------------------------- |
| Account already exists                    | 1 per 6 hours               |
| Email confirmation link                   | 3 per hour                  |
| Password reset link                       | 3 per hour                  |
| Password changed notice                   | 3 per hour                  |
| Email change link (current address)       | 3 per hour                  |
| Email change link (new address)           | 3 per hour                  |
| Address already in use notice             | 1 per 6 hours               |
| Address changed notice (previous address) | 3 per hour                  |
| New API key notice                        | 5 per hour                  |
| Account deleted notice                    | 3 per hour                  |

Mails over the limit are dropped silently, so a form can never be used to flood an inbox,
and its answer does not change. While Valkey is unreachable, mails wait in the outbox.

The code is split by responsibility:

- `packages/core/src/mail/`: the ports, the outbox logic and the worker
- `packages/mail/`: templates (HTML and plain text, EN and DE) and the providers
- `packages/db/src/repositories/mail-outbox.ts`: the outbox in PostgreSQL
- `apps/web/server/mail.ts`: wiring and the per-recipient limits

Templates are built with a small escaping HTML helper (`packages/mail/src/html.ts`) and
inline styles from the design tokens, because mail apps ignore most CSS. Texts live in
`packages/i18n` under `mail`.

## Email confirmation

1. Sign-up queues an `email_verification` mail in the language of the form.
2. When the worker sends it, it creates a random token, stores its SHA-256 digest in
   `user_tokens` (24 hours, single use) and puts the link
   `APP_ORIGIN/verify-email?token=…` into the mail. A newer mail removes the open tokens of
   older ones; retries of the same mail keep theirs.
3. The link opens a page with a button. Only submitting it uses the token, so mail scanners
   that follow links cannot confirm the address or use up the link. Opening the page looks
   the token up without changing it: a used, replaced or expired link shows "This link no
   longer works" right away instead of a button.
4. Signed-in users with an unconfirmed address see a notice on the start page with a
   button that sends a new link.

## Password reset

1. "Forgot your password?" on the sign-in page leads to `/forgot-password`, which asks only
   for the email address. Every valid address gets the same "check your inbox" page; a
   `password_reset` mail is queued only if an account uses it. Requests are limited to 5
   per hour per client address (503 while Valkey is down).
2. When the worker sends the mail, it creates a token like the confirmation link (stored
   as a SHA-256 digest, single use) that works for 30 minutes, and puts the link
   `APP_ORIGIN/reset-password?token=…` into the mail. A newer mail removes older links.
3. The link opens a form for the new password; opening it changes nothing, and a dead link
   says so right away. Submitting a valid password sets it, confirms the address, ends
   every session of the account and leads to the sign-in page. Nobody is signed in
   automatically.
4. A `password_changed` notice tells the owner about the change, with a link to reset the
   password again if it was not them. Changing the password in the account settings sends
   the same notice.

## Email address change

1. `/account/email` takes the new address and the current password (5 requests per hour
   per account). It stores a pending change in `pending_email_changes`, at most one per
   account; a new request replaces it and kills its links. The page shows what the change
   waits for and offers to cancel it.
2. An `email_change_old` mail goes to the **current** address, with the link
   `APP_ORIGIN/confirm-email-change?token=…` (24 hours, single use, digest in
   `user_tokens` together with the new address). Accounts whose address was never
   confirmed skip this step.
3. Confirming it queues an `email_change_new` mail to the **new** address with a second
   link. If another account already uses that address, an `email_change_taken` notice goes
   there instead, naming no account; the requester's page looks the same either way.
4. Confirming the second link sets the new address (confirmed), removes the user's other
   links and sends an `email_changed` notice to the previous address.
5. Both links open the same page with a button, like the other links; no sign-in needed.

## API key notice

Every API key created on `/account/api-keys` queues an `api_key_created` mail to the
account's confirmed address. It names neither the key nor its secret, only that a key was
created, and links to the key page so that an unknown key can be revoked at once. Keys
can only be created with a confirmed address, so the notice always reaches the owner.

## Account deletion

1. `/account/delete` deletes the account once its password and the typed username match.
2. The same transaction that deletes the account inserts an `account_deleted` row into the
   outbox: without a user ID (the account is gone) and with the address the account had.
   Every other queued mail of the account is deleted with it.
3. The worker sends the notice to that address: the account, its links and statistics are
   gone, the codes are never given out again, and a link to create a new account. It names
   no account. The row and its address are removed once the mail is sent or given up.

## Configuration

| Variable              | Description                                                |
| --------------------- | ---------------------------------------------------------- |
| `MAIL_PROVIDER`       | `resend` (production) or `file` (local development only)   |
| `MAIL_FROM_ADDRESS`   | Sender address, on the verified sending domain             |
| `MAIL_FROM_NAME`      | Sender name                                                |
| `RESEND_API_KEY`      | Only with `resend`: API key, starts with `re_`             |
| `MAIL_FILE_DIRECTORY` | Only with `file`: where mails are written. Default `.mail` |

The app does not start when the provider's settings are missing or invalid. Production
refuses `MAIL_PROVIDER=file` and the `re_change-me` placeholder.

## Local development

With `MAIL_PROVIDER=file`, every mail is written to `MAIL_FILE_DIRECTORY` (relative to the
app's working directory, so `apps/web/.mail/` for `pnpm dev:web`) instead of being sent:

- `<time>-<id>.html`: open it in a browser to see the mail as recipients do
- `<time>-<id>.json`: recipient, sender, subject, HTML and plain text

The directory is git-ignored. The end-to-end tests use the same provider and read links
from these files.

## Setting up Resend

1. Create an account at Resend and add the sending domain. Use a subdomain only for this
   app's mails, for example `mail.kandlink.com`, so its reputation is separate from other
   mail of the root domain. Choose the region closest to the users when adding the domain
   (for users in the EU, an EU region).
2. Add the DNS records that Resend shows for the domain. The exact values come from the
   dashboard; they have this shape (names relative to the root domain):

   | Type | Name                     | Value (example)                                 | Purpose                 |
   | ---- | ------------------------ | ----------------------------------------------- | ----------------------- |
   | TXT  | `resend._domainkey.mail` | `p=MIGfMA0GCSq…`                                | DKIM: signs every mail  |
   | MX   | `send.mail`              | `feedback-smtp.<region>.amazonses.com`, prio 10 | Return path for bounces |
   | TXT  | `send.mail`              | `v=spf1 include:amazonses.com ~all`             | SPF for the return path |

   The SPF and MX records sit on the `send` subdomain (the return path), so an SPF record
   of the root domain stays untouched.

3. Wait until Resend shows the domain as verified.
4. Create an API key with **Sending access** only, restricted to this domain. Store it as
   `RESEND_API_KEY` in the server's environment, never in a file in the repository.
5. Set `MAIL_PROVIDER=resend` and `MAIL_FROM_ADDRESS` to an address on the domain, for
   example `no-reply@mail.kandlink.com`.
6. Turn off open and click tracking for the domain. Account mails need neither, and
   click tracking would rewrite the links with tokens.

## DMARC

DKIM and SPF prove that a mail comes from the domain; DMARC tells receivers what to do
when neither check passes and sends reports. A mail passes DMARC when DKIM or SPF passes
and matches the domain in `From`.

1. Publish a TXT record at `_dmarc.kandlink.com` (it covers all subdomains):

   ```text
   v=DMARC1; p=none; rua=mailto:dmarc-reports@kandlink.com
   ```

   If the root domain already has a DMARC record, keep it and check that its `sp=` (the
   policy for subdomains) fits.

2. Send test mails and check the headers for `dkim=pass` and `dmarc=pass`. Read the
   reports for a few weeks and make sure that every service sending for the domain passes.
3. Tighten the policy to `p=quarantine`, then to `p=reject`. Keep `rua` while doing so.

## Checking a domain

```sh
dig +short TXT resend._domainkey.mail.kandlink.com
dig +short MX send.mail.kandlink.com
dig +short TXT send.mail.kandlink.com
dig +short TXT _dmarc.kandlink.com
```

On Windows, use `Resolve-DnsName -Type TXT resend._domainkey.mail.kandlink.com` (and
`-Type MX` for the MX record) in PowerShell.
