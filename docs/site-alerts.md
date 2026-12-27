# Staff alerts (site helper that emails the team)

Asked for by CLEMENCE on 27 Dec 2026. Plain code in the site: no AI and no Muse credit.

## What raises an alert

| Alert | When | Urgent (emailed at night) |
|---|---|---|
| New lead | Quote form sent | No |
| Router not reporting | No report for 75 minutes (routers fully report every 30), once | No |
| Router back | First report after that, once | No |
| Refund needed | Paid, but no code left | Yes |
| Wrong amount | Paid with the wrong amount | Yes |
| Payments not going through | 5+ unfinished checkouts at one lodge in the last hour, none paid (checked at each checkout) | Yes |
| Codes running low | A plan reaches its low mark, and again at 0 | No |
| Code with no sale | From the activity check (another change), audience "security" | Set by caller |

## Rules

- Saved first in `alerts` (Admin > Notices > Staff alerts), then emailed.
- Recipients: active team members with "Send alert emails" on (Admin > Team), plus ADMIN_ALERT_EMAIL if set.
  Security alerts go only to people with "Send security alerts" on, and are hidden from agents and from the Alerts page
  for everyone else. Both switches start off.
- Night is 10pm to 7am Lagos time: non-urgent alerts wait for the 7am summary.
- The same problem is not raised twice within 24 hours (6 for stuck payments).
- At most 20 alert emails a day (Resend's free plan: 100 a day, shared with customer code emails).
- No WiFi codes, passwords, phone numbers, customer names or customer emails in alert text.

## How it runs

- Event alerts are raised where the event happens (quote form, payment settle, checkout).
- Quiet routers: every router report notes its time in Upstash (`al:seen`). The routers' and the worker's frequent
  checks (`/api/router/poll`, `/api/worker/poll`) run `quickRouterCheck` at most every 5 minutes site-wide. It reads
  only Upstash, and wakes the database only when a router has been quiet too long, so Neon can still sleep.
- `/api/cron/alerts` (Vercel Cron, 06:00 UTC = 7am Lagos, CRON_SECRET) sends the morning summary, lists alerts that
  waited, and catches any quiet router the quick check missed.
- Muse: `GET /api/agent/alerts?days=7` (agent key, read-only, team alerts only). Works only once agent access is on.

## Testing

`tests/e2e_alerts.mjs` with `tests/fake_upstash_resend.mjs` (stand-ins for Upstash and Resend; RESEND_API_URL is
for local tests only).
