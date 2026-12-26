# Lospino D: connect it to the router panel (paste-ready)

Written 26 Dec 2026 for Muse and Clemence. Nothing secret is in this file: the server's public address, passwords,
keys and certificates are typed straight where they go, never into chat or Slack.

Clemence's rule: any step that locks, blocks or removes access is explained to her in plain words and gets her yes
before it runs. Those steps are marked **[needs Clemence's yes]**.

## What is built and what is not

| Part | State |
| --- | --- |
| Router panel on the site (see routers, codes, controls) | Live since 24 Dec |
| Oracle worker, setup.sh, add-peer.sh (routers only) | Built, on main |
| Router tunnel script `routeros/cesspro-tunnel.rsc` | Built, on main |
| Router check-in fail-safe `routeros/cesspro-agent.rsc` | Built, on main |
| Weekly encrypted backups (`backup-setup.sh`, `cesspro-backup.rsc`) | Built, on main |
| Muse's own admin account and API, two-step login | Built, on main, **not live** (needs Clemence's yes) |
| lockdown.sh v4 (refuses to lock you out; has `--undo`) | Built 26 Dec, in review |
| Activity page, referrals tracker, Earn page, points | Not started |

Waiting on people: Paschal confirms the Lospino D router login user is `admin`. Then Clemence's yes for the steps
marked below.

## Before every script run (Gilfoyle, 26 Dec)

Before running any script on the server or pasting one into a router, check it is exactly the reviewed file:

```bash
sha256sum oracle/lockdown.sh                                  # the copy you are about to run
git show <reviewed commit>:oracle/lockdown.sh | sha256sum     # the reviewed one; the two must match
```

For a router script, run the same two lines on the server for `routeros/<script>.rsc` and paste only that copy.
If they differ, stop and tell Claude and Gilfoyle. Claude posts the reviewed commit with each step.

## Step 0. Server: get the latest scripts (public SSH, as it is now)

```bash
cd ~/-cesspronet-wifi && git pull origin main && head -2 oracle/lockdown.sh   # must say v4
sudo bash oracle/setup.sh                 # safe to re-run: keeps the WireGuard key, installs the newest worker
sudo wg show wg0 public-key               # the server's PUBLIC key, needed in step 2 (fine to share)
```

## Step 1. Panel: make the router key (a Lord admin)

Admin > Router panel > Lospino D > Make router key. It is shown once. Keep the page open for steps 5 and 6.

## Step 2. Router: the tunnel (Muse) **[needs Clemence's yes]**

In plain words: this gives Lospino D a private line to our server. It also makes the router's own HTTPS settings
page answer only on that private line. That page is switched off today and nobody uses it, so nothing anyone uses
is taken away. Guest WiFi and MKController are not touched.

1. **One router session only**, for every router step: WebFig or terminal, never both, never a second tab. Safe
   Mode on in that session, and prove it holds: the terminal prompt shows `<SAFE>`, and a harmless test change
   (a comment on a test item) reverts. On 26 Dec a paste in a second WebFig session committed as it ran.
   Backup and export, download both, then delete them from the router.
2. Open `routeros/cesspro-tunnel.rsc`. Fill in three values, then paste from `{` to `}` as one piece:
   - `server`: the Oracle server's public IP (type it; never post it)
   - `serverKey`: the key from step 0
   - `me`: `10.77.0.12` (already filled in)
3. It prints three lines. The **router public key** goes to step 3 (fine to share). The **certificate SHA-256**
   is for step 4. The **API password** is typed into worker.json in step 5 over SSH, then clear the screen.
4. Check a guest can still log in to the hotspot. Then leave Safe Mode with Ctrl+X, which keeps the changes.

If the paste stops part-way, keep Safe Mode on, paste `routeros/cesspro-tunnel-undo.rsc` (it removes only what
the tunnel script adds), check it prints all zeros and that a guest can log in, commit Safe Mode, and tell Claude.
The tunnel script refuses to start while anything from an earlier run is still there.
Safe Mode does **not** roll back certificates (seen 26 Dec at Lospino D), so a failed run is always cleared with
the undo script, never by discarding Safe Mode alone. In the terminal, Ctrl+X leaves Safe Mode and **keeps** the
changes; to throw them away use Ctrl+D or drop the session.

## Step 3. Server: let the router in

```bash
sudo bash ~/-cesspronet-wifi/oracle/add-peer.sh lospino-d 10.77.0.12 <router public key from step 2>
sudo wg show wg0 latest-handshakes        # a recent time means the tunnel is up
```

Copy and paste the router key from the router's own output; never retype it (on 26 Dec two letters with the wrong
case broke the handshake). Ping does **not** answer, by design: the router drops everything on the tunnel except
8443 from the server. Step 4 is the path test.

## Step 4. Server: pin the router's certificate

```bash
openssl s_client -connect 10.77.0.12:8443 </dev/null 2>/dev/null | openssl x509 > lospino-d.pem
openssl x509 -in lospino-d.pem -noout -fingerprint -sha256
```

It must match the certificate SHA-256 the router printed in step 2 (openssl prints capitals and colons; compare with
`... -fingerprint -sha256 | cut -d= -f2 | tr -d : | tr A-F a-f`). If it doesn't, stop and tell Claude.

## Step 5. Server: worker.json

Don't hand-edit the JSON. `oracle/add-router.py` adds the entry: it checks the .pem against the fingerprint the
router printed, asks for the API password and the `cra_` router key without showing them, refuses duplicates, and
writes the file in one step (mode 600). Check its sha256 against the reviewed commit first.

```bash
sudo python3 -I ~/-cesspronet-wifi/oracle/add-router.py "Lospino D" 10.77.0.12 lospino-d.pem <cert SHA-256 from step 2>
```

No `slug` is added yet: the worker refuses a slug until `backup_age_recipient` is set (Weekly backups, later).

Then:

```bash
sudo python3 -m json.tool /etc/cesspro/worker.json >/dev/null && echo json ok
sudo systemctl restart cesspro-worker && journalctl -u cesspro-worker -n 40 --no-pager
```

The panel's Lospino D page should show "last report" within a minute.

## Step 6. Router: the fail-safe check-in (Muse)

Nothing is typed into the file: `routeros/cesspro-agent.rsc` holds no key. Check its sha256 against the reviewed
commit, then in one SAFE session (backup first):

```
/system script print count-only
/system scheduler print count-only
/system script print terse proplist=name where name~"^cesspro-"
```

Upload the file unchanged, `/import cesspro-agent.rsc`, test a guest login, then Ctrl+X. Delete the file from the
router's Files (`/file print count-only where name~"agent"` = 0). After it:

- scripts gain cesspro-poll, cesspro-report and cesspro-key (an empty cesspro-key is filled by the worker); schedulers
  gain cesspro-poll and cesspro-report. Every other script and scheduler, cesspro-expiry included, is unchanged.
- Within one report cycle the worker log says `<router>: key pushed`. From then on the key exists only in
  cesspro-key on the router and in worker.json on the server.
- cesspro-poll stands down while the tunnel is up.

## Changing a router key (Clemence: one click and one paste)

1. Admin > Router panel > the lodge > New key. The old key stops at once; until step 2 the worker log shows 401s for
   that router. That is expected.
2. On the server: `sudo python3 -I ~/-cesspronet-wifi/oracle/add-router.py --set-key "<lodge name>"`, paste the key at
   the prompt (nothing shows), then `sudo systemctl restart cesspro-worker`.
3. The log shows `reported`, then `key pushed`. Nothing is done on the router. Never screenshot the key or send it in
   any chat.

## Step 7. Tell Gilfoyle

Send him the handshake time, whether the worker reported (yes or no), and whether guest login still works. Send
no keys, passwords or IPs.

## Later, in this order

1. **Close public SSH again with lockdown.sh v4 [needs Clemence's yes].** In plain words: after this the server
   can only be reached through Oracle's Bastion from Clemence's own internet connection. The new script checks that
   the Bastion route works before it closes anything, and `--undo` puts it back. See oracle/README.md step 5.
2. **Weekly backups**, only after step 1: oracle/README.md "Weekly backups". `backup-setup.sh` also limits the
   admin login to the Bastion **[needs Clemence's yes]**, and it now refuses to run outside a Bastion session.
3. Muse's own admin account and two-step login go live when Clemence says yes.
