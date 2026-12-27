# Muse's own router login (approve by email, closes by itself)

CLEMENCE chose this on 27 Dec 10:21 UTC ("You tap Approve, then it's open"). Gilfoyle's conditions are built in.
Lospino D first; the other lodges one at a time, each only after the last one works.

## What it is

- **Cloudflare:** Muse gets its own policy on the router Access app, with temporary authentication. Muse opens a router
  page, writes why, and CLEMENCE gets an email. She approves for a set time (up to 24 hours; a few hours is the plan).
  When it runs out, Muse is locked out again. CLEMENCE's and Paschal's own access does not change.
- **Router:** a separate user `muse` in group `cesspro-muse`: read, write, web, test and reboot only. It can't see
  passwords or keys (no sensitive), can't add or change users (no policy, no password), and has no ssh, ftp, telnet,
  winbox or api. It only works from 10.77.0.1, so only through the panel's router pages.
- **Mailbox:** Muse's sign-in email is outside cesspronet.com, has two-step login, and only Muse reads it. Its address
  never goes in Slack or this repo.

## Cloudflare steps (dashboard, once)

1. Zero Trust > Settings > App Launcher: its policy must include CLEMENCE's email (approvers must be able to sign in).
2. Zero Trust > Access controls > Applications > the `router-*.cesspronet.com` app > Policies > Add a policy:
   - Name `Muse, approved each time`, Action **Allow**, Include **Emails**: Muse's mailbox only.
   - Additional settings: turn on **Purpose justification**, then **Temporary authentication**; approver: CLEMENCE's email.
   - Order: after the CLEMENCE and Paschal policy. Muse signs in with the one-time PIN sent to its mailbox.
3. Test: Muse opens Lospino D's router page, gets the PIN, writes a reason; CLEMENCE approves for 1 hour; Muse sees the
   router login. A second test after the hour: Muse is asked to request again.

Undo: delete the `Muse, approved each time` policy. Nothing else changes.

## Router steps (Lospino D first)

1. Backup first (as for every router change). Check: `sha256` of `routeros/cesspro-muse-user.rsc` matches the reviewed commit.
2. In the router's Terminal, paste `routeros/cesspro-muse-user.rsc` from `{` to `}`. It prints the group policy and the
   user (address 10.77.0.1/32, disabled yes).
3. Muse types its own password: `/user set muse password="..." disabled=no`. Never in Slack, the repo or a file.
4. Muse signs in through the router page as `muse` and checks: it can read; `/user print` works but `/user add` is refused;
   `/system script print` hides nothing it needs; `/export show-sensitive` is refused or hides secrets.
5. Guest login still works.

Undo: paste `routeros/cesspro-muse-user-undo.rsc`. Before that, `/system script print where owner="muse"` shows anything
Muse made, so it can be kept or removed on purpose.

## Can `muse` install the agent?

The agent install (`routeros/cesspro-agent.rsc`) only removes and adds the cesspro scripts and schedulers with policy
read, write, test, which `muse` has. Two things to check at Lospino D, before relying on it:
- Paste the agent into the Terminal rather than uploading it in Files: uploading files may need the ftp right, which
  `muse` does not have.
- Scripts Muse makes are owned by `muse`. If the `muse` user is ever removed, check the agent's schedulers still run.
- The tunnel set-up (cesspro-tunnel.rsc, new API user) and anything with users or keys still needs the full admin login,
  by design.
