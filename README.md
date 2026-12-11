# kandlink

A production-grade, privacy-friendly URL shortener.

> Status: early development. The project is built step by step; this README grows with it.

## Repository layout

| Path                     | Purpose                                        |
| ------------------------ | ---------------------------------------------- |
| `apps/`                  | Deployable applications (added in later steps) |
| `packages/tsconfig`      | Shared TypeScript configurations               |
| `packages/eslint-config` | Shared ESLint flat configurations              |
| `assets/brand`           | Original brand assets (logo)                   |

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

## Configuration

All domains, origins, brand names and email sender settings come from environment
variables documented in `.env.example`. `@kandlink/site-config` validates them with Zod at
startup and derives everything else (cookie domains, own host names, absolute URLs). An
invalid configuration stops the process with a list of the offending variables.

To change a domain or the brand, change the environment variables only. `pnpm check:domains`
fails if a configured domain is written anywhere outside `.env.example`,
`packages/site-config` or `docs/`.

## Scripts

| Command             | Description                                      |
| ------------------- | ------------------------------------------------ |
| `pnpm lint`         | ESLint (strict, type-aware, accessibility rules) |
| `pnpm format`       | Format all files with Prettier                   |
| `pnpm format:check` | Check formatting without writing                 |
| `pnpm typecheck`    | TypeScript type check of all packages            |
| `pnpm test`         | Run all Vitest test projects once                |
| `pnpm build`        | Build all packages that have a build step        |
| `pnpm verify`       | Run all of the above checks in CI order          |

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request:

- **verify:** formatting, lint, typecheck, tests and build (same order as `pnpm verify`)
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

## Security

See [SECURITY.md](SECURITY.md).

## License

Proprietary. See [LICENSE](LICENSE).
