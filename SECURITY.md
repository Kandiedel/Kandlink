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

### Logging (in place)

- Structured JSON logs (pino) through `@kandlink/logger`.
- Every log object, child logger binding and message is redacted automatically:
  passwords, tokens, API keys, secrets, cookies, sessions and CSRF values are replaced,
  IP addresses are truncated (IPv4 /24, IPv6 /48) and email addresses are removed.

### Error handling (in place)

- Business logic throws typed domain errors (`@kandlink/core`). `toPublicError` exposes
  only an error code, status and safe details; unexpected errors become a generic
  `internal` error without message, stack or cause.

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
