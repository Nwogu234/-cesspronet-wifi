# Agent access and two-step login: design (for review before any code)

Clemence's direction, 25 Dec 2026: people and agents work on the routers only through the Cesspro admin site.
The worker on the Oracle server holds the router tunnels. There are no WireGuard peers for people. Muse gets
its own named account, so everything it does can be traced back to it.

## 1. Roles

`admins.role` gets a third value, `agent`, next to `owner` (Lord admin) and `admin`.

- An agent account has **no password and no /admin login**. It works only through `/api/agent/*` with a token.
- What it can reach: router list and status, active sessions, hotspot users (profile, usage, expiry),
  stock counts per lodge and plan. **Codes are masked** (hotspot user names are the codes, and unused ones are
  worth money): the agent sees only the last 4 characters (`****1234`), plus the router-side id (`.id`).
  Guest MAC and IP addresses are masked too (`aa:bb:**:**:**:ff`, `10.5.x.x`). It can't reach the Team page, lodge add or delete, refunds, customers,
  orders, sales or leads.
- Only a Lord admin can create, renew or revoke an agent account or its token.

## 2. Agent token

- Format `cag_` + 32 random bytes (base64url), 256 bits. It's shown once when made, and only
  `sha256(token)` is stored (`agent_tokens.token_hash`, unique). It's shown once through a short-lived
  httpOnly cookie read by the next page, the same as the router key. It never goes in a URL.
- Columns: `id, admin_id (agent), token_hash, created_by, created_at, expires_at (<= created_at + 30 days),
  revoked_at, revoked_by, last_used_at, last_used_ip`.
- **One live token per agent account.** Making a new one revokes the old.
- It's accepted only as `Authorization: Bearer cag_...` on `/api/agent/*`. It's never set as a cookie and never
  accepted on `/admin` pages or server actions.
- Checks: hash lookup with a constant-time compare, not revoked, not expired, account role = `agent`, and
  env `AGENT_API_ENABLED=1`. That env var is the kill switch: unset means every agent route returns 503.
- Rate limit per token: 60 requests a minute and 600 an hour, using the existing attempts table pattern.
- Built (step 3): `src/lib/agent.ts` `withAgent()` wraps every `/api/agent/*` route. The limit counts that token's rows
  in `agent_calls` (every call with a well-formed key is logged, refusals too; a malformed header is refused without
  touching the database). Read routes: `GET /api/agent/routers`, `/api/agent/routers/<lodge>`, `/api/agent/stock`,
  `/api/agent/commands?lodge=`. Codes show as the last 4 characters, MACs as the last 2 parts, IPs as the last part;
  command payloads and results are left out. Reports now carry each hotspot user's router `.id` (`router_users.ros_id`)
  so step 4 can address users without codes. Team page: make an agent account, make/stop a key, switch it off.

## 3. What an agent may do

| Kind | Agent | Notes |
|---|---|---|
| read status, sessions, users, stock | yes | |
| `disable_user`, `enable_user`, `kick` | yes | addressed by router-side `.id` (never the full code); existing validation |
| `create_users`, `top_up` | **no** | they add stock worth money, so they stay with people |
| `service_set` (new) | request only | needs a Lord admin's Confirm (below) |
| `backup_pull` (new) | yes | encrypted .backup only (below) |

**`service_set`:** payload `{service, action, range}`.
- `service` must be one of: telnet, ftp, api, www, www-ssl, api-ssl, winbox, ssh.
- `action` must be one of: `disable`, `restrict`.
- `range` is a key into a server-side table of configured ranges (`mkc` = that router's MKController
  tunnel address, `tunnel` = 10.77.0.0/24). No free text reaches the router.
- Any `service_set` touching www, winbox, api, api-ssl or ssh is saved as `status='awaiting_confirm'`. It's
  queued only after a Lord admin presses Confirm on the router page. The confirming admin is recorded in
  `confirmed_by` and `confirmed_at`. Telnet and ftp `disable` need no confirm.
- The worker carries these out through REST `/ip/service` set, and refuses any service or value not on the list.

**Built (step 4a):** `POST /api/agent/routers/<lodge>/commands` takes `{kind, user}` (user = router `.id`) or
`{kind:'service_set', service, action, range}`; `DELETE ...?id=` cancels the agent's own unpicked command. The worker
sends its own token in `X-Cesspro-Worker` on reports, and only then are `service_set`/`backup_pull` handed out, so a
router's own check-in never gets them (the check-in script also fails any kind it doesn't know). `www-ssl` carries
the worker's connection, so it can only be limited to the tunnel, never switched off. The `mkc` range lives in
worker.json (`mkc_range`), not on the website. Lord admins are emailed when an agent asks for a change that needs
Confirm; Confirm and Refuse are on the router page. `backup_pull` is step 4b.

**Built (step 4b, option B, Gilfoyle 25 Dec):** the router runs its own `cesspro-backup` script (started by the worker
through REST, `dont-require-permissions=yes`), which pushes an aes-sha256 `.backup` by SFTP over the tunnel into a
chrooted, upload-only drop box per router (`oracle/backup-setup.sh`). The worker moves it out within the same run,
encrypts it with age, deletes the plain file, keeps 8, and reports name/size/sha256 to `POST /api/worker/backup`
(worker token + that router's key). Two failures in a row email the Lord admins. The router's backup password is
never on the server. This replaces the worker-side `backup_password` idea below.

**`backup_pull` (first idea):** the worker runs `/system backup save` with a password held only in worker.json on the
server (`backup_password`, one per router). It downloads the file over the tunnel, deletes it from the
router, and **encrypts it at once with `age`** to a public key (`backup_age_recipient` in worker.json). The
private key is kept offline by Clemence or Paschal, never on Oracle. Only the `.age` file is kept, in
`/var/lib/cesspro/backups/<lodge>/` (0700) on the Oracle server, rotating to the last 8. The plain file is
removed straight away. The RouterOS backup password stays as a second layer. The website stores only the name, size, sha256 and time. The agent never sees the password, and no
backup is stored in Postgres or Vercel.

## 4. Logging and notices

- New table `agent_calls`: `id, token_id, admin_id, at, ip, method, path, status`. Every agent request is
  logged, including refused ones. Rows are kept for **1 year** (they hold IPs), and the existing daily cron
  deletes older rows.
- Rate-limit counters live in Upstash (`INCR` with expiry, per token per minute and hour), not Postgres, so a
  busy agent doesn't wake Neon. If Upstash is down, agent routes fail closed with 503.
- `router_commands` already records `requested_by`. It gains `via_token uuid null` and `confirmed_by`.
- Each agent command sends a notice to the Lord admins (the existing web push and email), and the
  router page shows "requested by Muse (agent)".
- Admin > Activity is a new page for Lord admins: agent calls and all router commands, filterable by account.

## 5. Two-step login (TOTP) for people

- RFC 6238, SHA-1, 6 digits, 30 s step, ±1 step tolerance. Each code is accepted once
  (`admins.totp_last_step`).
- The secret is encrypted at rest with AES-256-GCM, using a key from env `TOTP_KEY` (32 bytes, Production
  only, Sensitive). It's stored as `totp_secret_enc` and is never shown again after setup.
- There are 10 recovery codes, each 10 random characters, stored as sha256 and shown once. Using one burns it.
- It applies to **every** login path into /admin: the owner email/password login and the linked customer
  login. The second step is checked in the one shared function that issues the admin session.
- **Required for Lord admins.** After the feature ships, a Lord admin without TOTP is sent to the setup page
  on next login, and that page is the only page they can open until setup is done. Setup is reachable with just the
  password, so it can never lock out the last Lord admin. Setup finishes only after the person enters a live code
  *and* one recovery code, which proves both work before enforcement. Optional for `admin`. Not used for `agent`,
  which has a token.
- If a Lord admin loses both the phone and the codes, another Lord admin can reset their TOTP from the Team page.
  If there's no other Lord admin, a reset needs a one-off env flag `TOTP_RESET_EMAIL=<email>` and a redeploy.
  The code then clears TOTP for that one admin only, once (it records the reset, so a second login with
  the flag still set does nothing). It logs the reset and notifies the other Lord admins. Remove the env var
  straight after use. The Team guide says the same.
- A failed second step counts in `admin_login_attempts` like a failed password.
- Built (step 2): the whole thing is off until `TOTP_KEY` is set, so shipping the code changes nothing on its own.
  "Once" for `TOTP_RESET_EMAIL` means once per deployment: the reset records `VERCEL_DEPLOYMENT_ID` in
  `admins.totp_env_reset_deploy` (migration 0016) and does nothing again until a new deployment.
  The setup secret and recovery codes are shown from a sealed httpOnly cookie scoped to `/admin/login/setup`
  (10 minutes), never in a URL. Turning TOTP on or resetting it moves `changed_at`, which ends older sessions.

## 6. Order of work

1. Migration: role `agent`, `agent_tokens`, `agent_calls`, TOTP columns, `router_commands` extra columns,
   status `awaiting_confirm`.
2. TOTP for people: setup page, login step, recovery codes. It ships first, on its own.
3. Agent token management on the Team page (Lord admin only), then `/api/agent/*` read routes.
4. Agent command routes (disable, enable, kick), then `service_set` with Confirm, then `backup_pull` in the worker.

Each step goes to Gilfoyle before merge. Nothing goes live without Clemence's yes.
