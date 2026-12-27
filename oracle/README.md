# Free Oracle server for the router panel

One Always Free VM (VM.Standard.E2.1.Micro, Ubuntu 24.04, home region UK South) is the panel's main link
to the lodge routers. Each router dials a WireGuard tunnel out to it (works behind carrier NAT). The worker
on it reads and controls the routers with the RouterOS REST API over the tunnel, and talks to the website
over outbound HTTPS only. **WireGuard (UDP 51820) is the only open port.** The routers' own check-in script
(`routeros/cesspro-agent.rsc`) is the fail-safe: it stands down while its tunnel is up.
The agent holds no key of its own: the worker writes each router's key into that router's `cesspro-key` script
(policy read, never run) whenever it differs, so a new key needs only `add-router.py --set-key` and a restart here.

Nothing here is run without Clemence's yes, and Gilfoyle reviews every file first.

## Order

1. **Create the VM** (Oracle console, Compute > Instances > Create): shape VM.Standard.E2.1.Micro
   ("Always Free-eligible"), image Canonical Ubuntu 24.04, public IP on, add your SSH *public* key.
   Never press Upgrade or Pay As You Go.
2. **Security list** (Networking > VCN > default security list): add ingress UDP 51820 from 0.0.0.0/0.
3. **SSH in once** and run `sudo bash setup.sh` from a copy of this folder. Note the server's WireGuard
   public key it prints.
4. **No admin WireGuard peers** (Clemence, 25 Dec: people and agents work only through the Cesspro admin
   website; the worker holds the router tunnels). `add-peer.sh` takes router addresses only.
   **If setup.sh was run before 25 Dec 11:30 UTC**, remove its old admin forwarding rule once:
   `sudo iptables -D FORWARD -i wg0 -o wg0 -s 10.77.0.96/27 -d 10.77.0.0/27 -p tcp -m multiport --dports 8443,8291 -j ACCEPT && sudo netfilter-persistent save`
5. **SSH through Oracle Bastion, then close port 22.** This locks access, so explain it to Clemence in plain
   words and get her yes first. Before anything, bring the server's copy of this folder up to date
   (`git pull`), and check `head -2 lockdown.sh` says **v4**: the copy cloned on 24 Dec never added the Bastion
   accept and shut new Bastion logins out on 25 Dec.
   Console: Identity & Security > Bastion > Create bastion, target VCN cesspro-vcn, target subnet cesspro-subnet,
   client CIDR allowlist = the admin's own public IP /32. Create a session of type *SSH port forwarding* to the
   instance's private IP, port 22, with a fresh SSH key, and keep it short (30-60 min). Connect with the command
   the console shows, then run `sudo bash lockdown.sh <cesspro-subnet CIDR>` from that session. It stops without
   changing anything unless that session really comes from the subnet. **Keep that window open**, open a second,
   new Bastion session and log in; only then, in the security list, replace "TCP 22 from 0.0.0.0/0" with
   "TCP 22 from <cesspro-subnet CIDR>". If the second login fails: `sudo bash lockdown.sh --undo` in the first window.
6. **One router** (Muse, after the backup, export and hotspot check in Gilfoyle's list): fill in and paste
   `routeros/cesspro-tunnel.rsc` (me = 10.77.0.12 for Lospino D, the first lodge), then
   `sudo bash add-peer.sh lospino-d 10.77.0.12 <router public key>`.
7. **Pin its certificate** from the server and compare with the fingerprint the router printed:
   `openssl s_client -connect 10.77.0.12:8443 </dev/null 2>/dev/null | openssl x509 > lospino-d.pem && openssl x509 -in lospino-d.pem -noout -fingerprint -sha256`
   They must match. Put the PEM and the fingerprint in worker.json.
8. **Worker token:** `python3 -c "import secrets; print('crw_' + secrets.token_urlsafe(32))"` on the server.
   The token goes in worker.json. Only its hash, `printf %s '<token>' | sha256sum`, goes into Vercel as
   `ROUTER_WORKER_TOKEN_SHA256` (Production; a change there needs Clemence's yes).
9. **worker.json** (below), then `sudo systemctl start cesspro-worker` and `journalctl -u cesspro-worker -f`.
10. Watch the panel for a day, then the other three lodges, one at a time (OKC 10.77.0.11, then .13, .14).

## /etc/cesspro/worker.json

Root-only: `sudo install -m 600 /dev/null /etc/cesspro/worker.json && sudo nano /etc/cesspro/worker.json`.
systemd hands the service its own copy (LoadCredential), so the file never needs to be readable by the worker
user. It never goes in the repo, the unit file, chat, Slack or shell history.

```json
{
  "site": "https://cesspronet-wifi.vercel.app",
  "worker_token": "crw_...",
  "backup_age_recipient": "age1... (PUBLIC key only; the private key stays offline with Clemence or Paschal)",
  "routers": [
    {
      "name": "Lospino D",
      "address": "10.77.0.12",
      "port": 8443,
      "api_user": "cesspro-api",
      "api_password": "...",
      "router_token": "cra_... (the key from Admin > Router panel > Router key for this lodge)",
      "cert_sha256": "ab12...",
      "cert_pem": "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n",
      "slug": "lospino-d",
      "mkc_range": "the MKController address range Block A' used, such as 1.2.3.4/32 (optional)"
    }
  ]
}
```

`mkc_range` is only used when a Lord admin confirms a "limit to MKController" service change. Without it such a
change fails safely and nothing on the router is touched.

Rotate a router's key from the panel, its API password on the router, or the worker token, whenever anyone
with access leaves; then update this file and `sudo systemctl restart cesspro-worker`.

## Weekly backups

1. On a computer of Clemence's or Paschal's (not the server): `age-keygen -o cesspro-backups.key`. Keep that file
   offline, with each router's backup password. Put only the `age1...` public key in worker.json.
2. On the server, only after step 5 is done and from a Bastion session (it limits the admin login to the
   Bastion, so Clemence's yes first; it refuses to run from anywhere else): `sudo bash backup-setup.sh <Bastion subnet CIDR> lospino-d 10.77.0.12`.
   It prints the drop-box password once. Add `"slug": "lospino-d"` to that router in worker.json and restart the worker.
3. Muse installs `routeros/cesspro-backup.rsc` on the router with that password and a new backup password.
4. Router panel > the lodge > Backup now. The table shows the new backup within a minute or two. After that the
   worker makes one every week by itself and keeps the last 8 in `/var/lib/cesspro/backups/<lodge>/`.
5. Send Gilfoyle `iptables -S INPUT | grep -c "dport 22"`.

If RouterOS's SFTP can't agree a sha2 MAC with the server, run backup-setup.sh once more with `--sha1` at the end.
It adds hmac-sha1 last in the list, for every router. Delete `/etc/cesspro/backup-sha1` and re-run once RouterOS can do sha2.

To open a backup: `age -d -i cesspro-backups.key file.backup.age > file.backup`, then restore it on a router with
that router's backup password.

## Never

- **Never switch off www-ssl on a router, and never limit it to anything but the tunnel (10.77.0.0/24).** It is the
  worker's own way in. As long as it stays open to the tunnel, a wrong change to winbox, api, api-ssl, www or ssh
  can always be undone from the panel. The site and the worker both refuse any other www-ssl change; keep it so.

## Good to know

- The server holds every router's key, so turn on two-step login (MFA) for the Oracle account before launch.

- Oracle may stop a free VM that looks idle for 7 days. The fail-safe check-ins take over by themselves;
  restart the VM from the console (Instances > Start).
- Sign in to Oracle about once a month, or a free account can be closed after 30 idle days.
- Backups: the worker will pull a weekly export (next step, not in this version).
- Time top-ups over the worker still need Muse's `cesspro-extend` script; data top-ups work.

## Keep the free VM from looking idle

Oracle may reclaim an Always Free VM when, over 7 days, its CPU (95th percentile) and network both stay under 20%
([Always Free Resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm)). The worker alone is
far below that. `cesspro-keepbusy.service` burns a capped 35% of the CPU at the lowest priority (idle scheduling,
nice 19, weight 1), so the worker always comes first. It runs `sha256sum /dev/zero` as a throwaway user with no
network and no write access. Check its sha256 against the reviewed commit, then:

```bash
sudo install -m 644 oracle/cesspro-keepbusy.service /etc/systemd/system/cesspro-keepbusy.service
sudo systemctl daemon-reload && sudo systemctl enable --now cesspro-keepbusy
systemctl is-active cesspro-keepbusy cesspro-worker
```

Undo: `sudo systemctl disable --now cesspro-keepbusy && sudo rm /etc/systemd/system/cesspro-keepbusy.service`.

## Open a router from the panel (Cloudflare Tunnel)

Design and security conditions: docs/router-access-design.md. Do these in order. Check each file's sha256 against
the reviewed commit first. Before step 1: Cloudflare account 2FA on, and cesspronet.com active on Cloudflare.

1. Install cloudflared from Cloudflare's signed apt repository (pkg.cloudflare.com, per Cloudflare's own
   instructions for this Ubuntu release). Check: `cloudflared --version`.
2. Create the tunnel. `cloudflared tunnel login` prints a link: CLEMENCE opens it and picks cesspronet.com. Then:
   ```bash
   cloudflared tunnel create cesspro-routers          # prints the tunnel id (a uuid)
   sudo install -d -m 755 /etc/cesspro/cloudflared
   sudo install -m 600 -o root ~/.cloudflared/<tunnel id>.json /etc/cesspro/cloudflared/tunnel.json
   ```
3. Write the config and the pinned certs, then check it:
   ```bash
   sudo python3 -I oracle/make-cloudflared-config.py <tunnel id>
   cloudflared tunnel --config /etc/cesspro/cloudflared/config.yml ingress validate
   ```
4. Point each printed hostname at the tunnel: `cloudflared tunnel route dns cesspro-routers router-<slug>.cesspronet.com`.
5. Access BEFORE the service starts. In Cloudflare Zero Trust, make ONE self-hosted Access application for the
   wildcard `router-*.cesspronet.com` (so a router added later is covered at once): deny by default, allow exactly
   CLEMENCE's and Paschal's emails, session 8 hours or less.
6. Start it:
   ```bash
   sudo install -m 644 oracle/cesspro-cloudflared.service /etc/systemd/system/cesspro-cloudflared.service
   sudo systemctl daemon-reload && sudo systemctl enable --now cesspro-cloudflared
   systemctl is-active cesspro-cloudflared cesspro-worker
   sudo ss -ltnp | grep cloudflared        # only 127.0.0.1 may be listed (its metrics port)
   ```
   If cloudflared refuses a router's certificate, put that router's cesspro-ca cert in its caPool instead. Never
   noTLSVerify.
7. Remove the account-wide login file: `rm ~/.cloudflared/cert.pem ~/.cloudflared/<tunnel id>.json`. It is only
   needed to create tunnels or DNS routes. Log in again if that's ever needed.
8. Test from a phone that is not on a lodge WiFi. Without the Access login, nothing loads. After it, WebFig loads.

Undo: `sudo systemctl disable --now cesspro-cloudflared`, then delete the tunnel and its DNS records in Cloudflare.

## If the VM is ever lost

The routers' check-in (routeros/cesspro-agent.rsc) talks to the site directly, so the panel keeps working without
the server. To rebuild: a new Always Free VM, then setup.sh, add-peer.sh for each router and add-router.py for each
router, all from this repo, with new keys (a new server WireGuard key, a new key per router from the panel). Never
restore copies of the old keys.

A new server WireGuard key also means each router's "cesspro oracle" peer must get the new server public key. The
panel can't do that once MKController is gone, because the panel reaches routers only through that tunnel. So it is
a reviewed router step, done at the lodge or from the lodge LAN, one router at a time with a backup first.

## Add a new router with a join file (once set up, no server steps per router)

Design and Gilfoyle's conditions: docs/router-join-design.md. Paschal's steps: docs/add-router-guide.md.
For a NEW lodge router only. The four lodges set up by hand (.11-.14) stay in worker.json and are never touched.

### One-time server setup (CLEMENCE's yes first; check each file's sha256 against the reviewed commit)

```bash
cd ~/cesspronet-wifi && git pull
sudo install -m 755 oracle/cesspro-worker.py oracle/cesspro-join-helper.py oracle/make-cloudflared-config.py /opt/cesspro/
sudo install -d -o cesspro-worker -g cesspro-worker -m 700 /var/lib/cesspro/joins /var/lib/cesspro/state/routers
sudo install -d -o root -g root -m 755 /var/lib/cesspro/joins-done
sudo install -m 644 oracle/cesspro-worker.service oracle/cesspro-join-helper.service oracle/cesspro-join-helper.path oracle/cesspro-join-helper.timer /etc/systemd/system/
sudo install -m 644 oracle/cesspro-xtables-lock.conf /etc/tmpfiles.d/ && sudo systemd-tmpfiles --create /etc/tmpfiles.d/cesspro-xtables-lock.conf
sudo systemctl daemon-reload
sudo systemctl enable --now cesspro-join-helper.path cesspro-join-helper.timer
sudo systemctl restart cesspro-worker
journalctl -u cesspro-worker -n 5      # "started for 4 router(s), 0 of them joined with a join file"
sudo systemctl start cesspro-join-helper && systemctl status cesspro-join-helper --no-pager | tail -3   # ran, no "refused"
sudo wg show wg0 peers | wc -l          # still 4: the helper never changes the hand-made peers
```

- The helper's folder check needs `/var/lib/cesspro` owned by root and not group/other-writable (setup.sh made it so).
- Nothing else opens on the server. Door rules (`iptables -S INPUT | grep cesspro-join-door`) appear only while a
  router is joining, and only for its own address and port 8099.

### One-time firewall steps before the first join (CLEMENCE's yes 27 Dec 09:42; Gilfoyle's ruling 27 Dec)

Run each block on its own and send the output. Undo for blocks 2 and 3 is block 6.

1. Save a copy of the rules running now (not the saved file), and check it holds the SSH rule:
   ```bash
   sudo sh -c 'iptables-save > /root/iptables.before-join' && sudo wc -l /root/iptables.before-join
   sudo grep -c -- '--dport 22 -j ACCEPT' /root/iptables.before-join      # 1 or more
   sudo iptables -S INPUT && sudo iptables -S FORWARD
   ```
   Then compare running and saved rules. If it does not print SAME, STOP and tell Gilfoyle: something runs unsaved.
   ```bash
   diff <(sudo iptables-save | grep -v '^#' | sed 's/\[[0-9]*:[0-9]*\]//') <(sudo grep -v '^#' /etc/iptables/rules.v4 | sed 's/\[[0-9]*:[0-9]*\]//') && echo SAME
   ```
2. Routers may not reach each other through the server:
   ```bash
   sudo iptables -I FORWARD 1 -i wg0 -j DROP && sudo netfilter-persistent save
   ```
3. ONLY AFTER CLEMENCE'S YES for this step. Skip it until then. Remove the unused SSH rule for 10.77.0.96/27 (it overlaps the join pool .96-.99; no peer uses it, nobody loses
   access). First check it shows exactly one line, then delete that line:
   ```bash
   N=$(sudo iptables -L INPUT -n --line-numbers | awk '/10\.77\.0\.96\/27/ {print $1}'); echo "$N"   # must be ONE number
   sudo iptables -L INPUT -n --line-numbers | sed -n "$((N+2))p"     # shows the tcp 22 rule from 10.77.0.96/27
   [ "$(echo "$N" | wc -w)" = 1 ] && sudo iptables -D INPUT "$N" && sudo netfilter-persistent save   # does nothing unless N is one number
   ```
   The general tcp 22 rule stays (CLEMENCE's accepted risk, 26 Dec). Closing it is lockdown.sh, with its own yes.
4. Checks (all must hold):
   ```bash
   sudo iptables -S FORWARD | sed -n 2p        # -A FORWARD -i wg0 -j DROP
   sudo iptables -S INPUT | grep -c 10.77.0.96  # 0 once step 3 is done (1 before)
   sudo wg show wg0 latest-handshakes           # 4 lines, all within the last few minutes
   ```
   The panel shows all four lodges reporting, and CLEMENCE's router login page still opens.
5. Join helper fix (PR 59, main c5b4a34). Check both hashes first, then install:
   ```bash
   cd ~/cesspronet-wifi && git fetch && git checkout c5b4a34
   for f in oracle/cesspro-join-helper.service oracle/cesspro-xtables-lock.conf; do h=$(sha256sum $f | cut -c1-64); echo $f; echo ${h:0:32}; echo ${h:32}; done
   #   cesspro-join-helper.service  e821d11225f852eed2a14e46f93e6d07 0c77b68278e0158cf58b957a6a5a9211
   #   cesspro-xtables-lock.conf    b454706c23eb81eb97f20311cc372a21 d156efa2f93b08efcf06bde4e2019210
   sudo install -m 644 oracle/cesspro-join-helper.service /etc/systemd/system/
   sudo install -m 644 oracle/cesspro-xtables-lock.conf /etc/tmpfiles.d/ && sudo systemd-tmpfiles --create /etc/tmpfiles.d/cesspro-xtables-lock.conf
   sudo systemctl daemon-reload && sudo systemctl start cesspro-join-helper
   systemctl status cesspro-join-helper --no-pager | tail -3   # success, no 226/NAMESPACE
   ```
6. Undo for blocks 2 and 3 (puts the saved rules back):
   ```bash
   sudo sh -c 'iptables-restore < /root/iptables.before-join' && sudo netfilter-persistent save
   ```

### One-time Cloudflare record (CLEMENCE's yes; Gilfoyle's conditions)

A wildcard in Cloudflare must be the whole first label, so `router-*` is only a literal name. Use instead:
DNS > Add record: CNAME, name `*`, target `<tunnel id>.cfargotunnel.com`, proxied (orange cloud). Delete the literal
`router-*` record. Names that already have a record (apex, www, mail, the four `router-...`) are not changed.

- The Access app for `router-*.cesspronet.com` stays as it is.
- The tunnel only serves `router-<slug>.cesspronet.com` names and answers 404 to anything else (make-cloudflared-config.py
  enforces both). Never add a non-router hostname to this tunnel: under the wildcard it would be public with no Access.
- Test from outside (phone off WiFi), and send both results to Gilfoyle:
  `https://router-zz-test.cesspronet.com` shows the Cloudflare Access login first, and `https://zz-test.cesspronet.com`
  gives a 404.
- Read back MX and TXT records after the change: unchanged.

### One-time Vercel settings (Production; CLEMENCE's yes)

- `JOIN_SERVER_ENDPOINT` = the server's public IP (the routers already use it).
- `JOIN_SERVER_WG_KEY` = `sudo wg show wg0 public-key` (public).
Without both, Add router makes no file ("This join file has run out").

The join file talks to `https://cesspronet-wifi.vercel.app` (the same site the agent uses). It is set in one place:
`SITE` in src/lib/router-joins.ts. When the lodges move to cesspronet.com, change it there and in the agent together.

### What happens per router (nothing to type here)

The router calls the site; the worker writes `/var/lib/cesspro/joins/<slug>.peer`; the helper adds the peer and the
door rule; the router hands its API password to the worker inside the tunnel; the worker checks the certificate;
Paschal taps Confirm; the worker gets the router key, saves `/var/lib/cesspro/state/routers/<slug>.json`, serves the
router, pushes the key and writes `<slug>.host` so the helper adds `router-<slug>.cesspronet.com`.
Remove router in the panel takes the peer, door rule, hostname and state file away again. It does not touch the router
itself: to use that router again, run `routeros/cesspro-tunnel-undo.rsc` on it first.

Weekly backups and closing telnet, ftp and api on a joined router are still the hand steps above, each with
CLEMENCE's yes.
