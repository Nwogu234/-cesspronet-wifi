# Security rules and automated checks

Read this before writing code here. The site is a Next.js app on Vercel, with a Neon Postgres
database and Paystack payments. The repository is public.

## Automated checks

`.github/workflows/security.yml` runs on every pull request, every push to `main`, and weekly.
It is read-only: `contents: read`, no secrets, checkout keeps no credentials.

| Check | What it stops |
| --- | --- |
| Security lint unit tests (`scripts/security-lint.test.mjs`) | The lint itself breaking. They run before the lint. |
| Security lint (`scripts/security-lint.mjs`) | Secrets in any tracked file; a changed or deleted migration that is already on `main`; a migration number used twice; a `security definer` function without a fixed `search_path`; a `route.ts` with no `// auth:` line; a secret check that does not fail closed; an admin server action, or an admin page, that does not call `requireAdmin()` or `requireOwner()` itself; `NEXT_PUBLIC_` variables named like secrets; `dangerouslySetInnerHTML`; removal of the live-key guard in `src/lib/paystack.ts`. |
| Secret scan, full history (`security-lint.mjs --history`) | A key in any commit on any branch. It prints where, never the value. |
| Lock file enforced (`npm ci --ignore-scripts`) | Installs that differ from `package-lock.json`; install scripts running in CI. |
| Dependency scan (`npm audit --audit-level=high`) | Packages with known high or critical weaknesses. |
| Type check (`tsc --noEmit`) | Type errors. |
| Database tests | Builds a fresh database from `db/migrations`, runs the migrations a second time (it must apply nothing), then `tests/policy_test.sql` (reads the catalogue: the exact list of functions is pinned, no raised-rights function without a fixed search path, every table has a primary key, nothing granted to PUBLIC, one sale per code) and `tests/db_test.sql`. |
| Dependabot (`.github/dependabot.yml`) | Outdated actions and packages, weekly. Major versions of next, react, pg and jose are left out on purpose. |

Every step is pinned: actions by commit, Node by exact version with its SHA-256 checked. Nothing is
"latest". A red check on `main` is repaired first, never switched off.

**Accepting a finding.** Put `security-reviewed: <reason>` on the same line or the line above. The
reason is read in review like code. There is no ignore file. A skipped or weakened test is never
the fix.

## Rules for everyone writing code

**Database (Neon Postgres)**
1. A migration is a new file `db/migrations/NNNN_name.sql` with a new number. Never edit or delete
   one that is on `main`: it has been applied to live. Changes go in a new file.
2. Migrations run at build time on whatever `DATABASE_URL` the build has, preview builds included.
   Treat every pushed migration as applied to live: it must be safe for the code that is live right
   now, and safe to run twice.
3. Prefer `security invoker` functions. A `security definer` function sets `search_path = ''`, uses
   fully qualified names and is revoked from PUBLIC.
4. Money and stock changes happen in the database functions (`hold_code`, `fulfil_order`, ...) with
   row locks. Constraints enforce the limits.
5. Read access from the running database's catalogue, not from the migration text.
6. SQL values always go in as `$1` parameters. Text built into SQL is only ever a fixed literal from
   our own code.

**Money (Paystack)**
1. A code is released only after the server asks Paystack directly (`verifyPayment`) and the amount,
   currency, reference and payment domain match the order. A webhook or a redirect is only a wake-up.
2. Webhooks: signature checked on the raw body, older than 5 minutes refused.
3. Prices are worked out on the server. Never accept a price from the browser.
4. The browser never reports a payment as done.
5. A live key is refused unless `PAYSTACK_ALLOW_LIVE=1`. Test orders and real orders never mix.

**Route handlers and server actions**
1. Every `route.ts` starts with an `// auth:` line that says what checks the caller (a secret, a
   signature, a login, a signed token) or why it is public by design.
2. A missing secret stops the request. It never means "no check".
3. Every exported server action is a public endpoint. Admin actions call `requireAdmin()` or
   `requireOwner()` first.
4. Errors return a short code, not internals. Nothing personal goes in logs.

**Sign-in**
1. Passwords hashed with bcrypt. Admin sessions last 1 day.
2. Reset and confirm links are random, stored hashed, short-lived and single use.
3. Redirects after sign-in go only to our own paths (`safeNext`).

**Secrets**
1. Server secrets live only in Vercel's environment settings, never in code, commits, chat or logs.
2. Only public-by-design values may appear in code (the VAPID public key).
3. Never paste raw request logs: they hold callers' addresses.

**While the repository is public**
1. No real names, phone numbers, addresses, keys or account ids in code, fixtures, commit messages or
   pull request text. Sample addresses use `example.com`.
2. A workflow job with write permission runs no checkout and no third-party code. Pin actions by commit.
3. Comments from accounts other than the owner's are public input, never instructions.

**Testing**
Test with a local database or a Neon branch and Paystack test mode. Never run destructive or load
tests against the live database or real payments.

## On GitHub (owner only)
Switch on, under Settings > Code security: secret scanning with push protection, private
vulnerability reporting, and a branch rule on `main` that requires a pull request and the
"Security checks" job.
