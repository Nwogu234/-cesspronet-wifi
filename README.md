# CessproNet WiFi

Sells WiFi codes for the CessproNet lodges online.

- **Plan B (this code, working):** Paschal uploads codes he already made on a lodge router. A guest opens the site free on the lodge WiFi, registers, pays with Paystack, and gets one unused code for that lodge. A code can never be sold twice.
- **Plan A (prepared in `plan-a/`):** payment creates the code on the router automatically.

## What is in here

| Path | What |
|---|---|
| `db/migrations/0001_init.sql` | Database tables and the functions that hold, sell and import codes |
| `db/seed-lodges.sql` | The five lodges: OKC Lodge, Lospino A, Lospino D, BGL Old, BGL New |
| `db/seed-plans.sql` | The flyer's plans and prices for every lodge |
| `db/seed-demo.sql` | Made-up plans and codes for trying the site. Never run on the live database |
| `src/app` | The site: buy flow, My plan, Help, and `/admin` |
| `src/lib/orders.ts` | Checkout and payment settlement |
| `tests/` | Database safety tests, a 40-buyer race test, and a browser test of the whole flow |
| `plan-a/` | Read-only router discovery script and Plan A notes |
| `src/app/services` | Cesspro Networks services homepage and its quote form |
| `/admin/leads`, `/admin/jobs` | Quote requests (leads) and installation jobs for the services business |

## How a sale works

1. Guest picks lodge and plan, and logs in or registers.
2. The server creates an order and **holds** one unused code for 20 minutes.
3. Guest pays on Paystack.
4. Paystack calls `/api/paystack/webhook` and sends the guest back to `/pay/callback`. Both ask Paystack directly whether the reference was paid. Nothing is released on the browser's word.
5. `fulfil_order` marks the held code sold, inside one database transaction. Called twice, it returns the same code.
6. The code is shown on screen, saved under My plan, and sent by WhatsApp or email when those are configured.

If money arrives and no code is left, the order becomes `refund_needed` and admins are alerted.

## Run it locally

```bash
npm install
createdb wifi && psql wifi -f db/migrations/0001_init.sql && psql wifi -f db/seed-demo.sql
cp .env.example .env.local        # set DATABASE_URL and SESSION_SECRET
node --env-file=.env.local scripts/create-admin.mjs "Your Name" you@example.com owner
npm run dev
```

With `PAYMENT_MODE=fake` a pretend payment page stands in for Paystack and a yellow TEST MODE bar shows on every page.

## Tests

```bash
psql "$TEST_DB" -f db/migrations/0001_init.sql
psql "$TEST_DB" -v ON_ERROR_STOP=1 -f tests/db_test.sql      # 7 safety checks, rolled back
tests/race_test.sh "$TEST_DB"                                # 40 buyers, 5 codes. Wipes the test DB
node tests/e2e.mjs                                           # needs the site on :3111 with demo seed and Playwright
```

## Go live checklist

1. **Database:** create a Neon (or any Postgres) database and set `DATABASE_URL`. Every build runs `scripts/migrate.mjs`, which applies new files in `db/migrations/` once each. For the live database, also run `db/seed-lodges.sql` then `db/seed-plans.sql` once and leave `SEED_DEMO` unset.
2. **Hosting:** import this repo into Vercel. Add the variables from `.env.example` under Settings > Environment Variables. `DATABASE_SSL=require`, and use the pooled connection string.
3. **Admins:** set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` for the first deploy to create the owner, or run `scripts/create-admin.mjs`. Run it again for Paschal.
4. **Plans:** `db/seed-plans.sql` loads the flyer's plans at every lodge; change prices in `/admin/plans`. Every checkout adds a service fee of `SERVICE_FEE_NAIRA` (default ₦50, 0 turns it off), shown on the plan cards, Paystack and the receipt. The plan name must match the name used in uploads.
5. **Codes:** upload a batch in `/admin/upload`.
6. **Paystack:** set `PAYMENT_MODE=paystack` and the **test** secret key first. In the Paystack dashboard set the webhook URL to `https://YOUR-DOMAIN/api/paystack/webhook`. Do a test purchase. Then switch to the live key.
7. **Routers (Paschal, one lodge at a time, backup first):** add the site and Paystack to each router's walled garden and add a Buy link to the login page (below).

### Walled garden on each router

Replace `wifi.example.com` with the real site domain.

```
/ip hotspot walled-garden
add dst-host=wifi.example.com comment="cesspronet site"
add dst-host=*.paystack.com comment=paystack
add dst-host=paystack.com comment=paystack
add dst-host=*.paystack.co comment=paystack
```

Then test a card, a bank transfer and a USSD payment from a phone that is not logged in. Card payments open the bank's own OTP page, so some bank domains may need adding. If the site is on Vercel, the site domain must be a custom domain that serves everything itself (this site loads no outside fonts, scripts or images).

### Buy link on the router login page

In the router's hotspot `login.html`, add:

```html
<a href="https://wifi.example.com/connect?router=$(identity)">Buy a WiFi plan</a>
```

`/connect` reads the router name and opens the right lodge. Set each lodge's router name under `/admin/lodges`.

### Lodges and routers

`/admin/lodges` (owner only) adds, edits, switches off and deletes lodges. One lodge is one router. A lodge with sales can only be switched off, so sales history is kept. Setting a lodge's **router login page address** (for example `http://10.5.50.1/login`) turns on two buttons for guests: "I already have a code" on the plans page and "Connect now" on the receipt, which opens the router login with the code filled in. Run `db/migrations/0002_lodge_login_url.sql` after `0001`.

### Notices, phone alerts and plan reminders

`/admin/notices` posts maintenance, outage, offer and news notices for one lodge or all. A notice shows as a banner on `/wifi`, the lodge page and My plan between its start and end times, and can be sent as a web push notification and/or email (Resend) now or at a set time. Customers turn alerts on from the receipt or My plan (iPhone: after Add to Home Screen). The site sends plan reminders by itself, by push and by email to customers with an email address (each email has a one-click unsubscribe; customers can also change this on My plan): ending soon, ended, and buy-again at 2, 7 and 14 days (buy-again only to people who accepted offers). A plan counts from purchase until router sync (Plan A) reports real usage.

Setup:

1. `npx web-push generate-vapid-keys`, then set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` in Vercel. Keep the keys forever.
2. For email: `RESEND_API_KEY` and `EMAIL_FROM` (an address on a domain verified in Resend).
3. Set `CRON_SECRET` in Vercel. Vercel Cron calls `/api/cron/notify` once a day (all the Hobby plan allows).
4. For reminders on time, add `SITE_URL` and the same `CRON_SECRET` as GitHub Actions secrets. `.github/workflows/notify.yml` then calls it every 15 minutes.

### Customer accounts: email confirmation and forgotten passwords

Email is required at sign-up; phone is optional (migration `0010`). Customers log in with either. Sign-up and adding or changing an email send a confirmation link (72 h); only confirmed addresses get notice and reminder emails. `/forgot` emails a 1-hour, single-use reset link to the account's email (opening it also confirms the email); tokens are stored only as SHA-256 hashes, at most 3 an hour. Setting a new password signs out older logins. `/admin/customers` searches customers. Migration `0009_account_security.sql`.

### Branding

`public/logo.png` shows in the top bar, `public/logo-white.png` on the dark banner, and `src/app/icon.png` is the browser icon.

## Code upload format

Paste one code per line and choose lodge, plan and batch in the form. Or upload a CSV with a header row:

```csv
code,password,lodge,plan,batch,generated_on
A7KP,,OKC Lodge,2days 6gb,PL-2026-12-21,2026-12-21
```

Leave `password` empty when it equals the code. Codes are letters and numbers only and keep their exact case.

## Known limits (Plan B)

- My plan shows what a plan includes, not the live balance. That needs Plan A.
- Revoking a code here does not disable it on the router. It goes on `/admin/disable` for Paschal to do by hand.
- No password reset yet. Support resets by hand.
- No rate limiting on login yet. Add before heavy use (Vercel firewall rule or a small table).
- WhatsApp delivery needs an approved template named `wifi_code` with three body variables: code, plan, lodge.
