# Add a new router in a few clicks (design, not built)

Goal (CLEMENCE, 27 Dec): Paschal adds a new lodge in the panel, puts one file on the new router, and the router
joins the panel by itself: tunnel, server peer, worker entry, router key, certificate pin, "Open router" link and
fail-safe agent. No keys are copied by hand, nothing is typed on the Oracle server, and no Slack or chat step.

Today each router needs about ten hand steps (fill and paste the tunnel script, add-peer.sh, openssl pin,
add-router.py with two hidden pastes, make-cloudflared-config.py, a DNS route, restarts, agent import). Most of the
mistakes in the first four lodges came from those steps: a retyped key with a wrong letter, a mispasted cra_ key,
a lost API password, a key shown in a screenshot.

Muse's notes (27 Dec) agree: one file carries tunnel, key and agent; the server side creates itself on the first
call home; the panel does the read-back checks (fingerprint, item counts) and shows "joining" then "online". No
Safe Mode key press is needed: `/import` runs without a terminal session to drop, so the file undoes its own
changes on any failure instead. No MKController link is needed either, since Paschal is at the lodge.

## What Paschal does

1. Admin > Routers > the lodge > **Add router**. (Lord admin only. The lodge must exist already.)
2. **Download join file.** The panel shows "Works once, for 60 minutes".
3. At the lodge, on the new router (WebFig or Winbox): drag the file into **Files**, open **Terminal**, type
   `/import cesspro-join.rsc`.
4. Watch the panel. It goes: Waiting for router > Router called in > Tunnel up > Joined. Then test a guest login.

## How the keys travel (the hard part)

Rule: **the file holds no lasting secret.** If it leaks after use, it is worthless. If it leaks before use, it
can only make one device ask to join as this lodge, within the hour, and the panel shows which device did.

| Secret | Made where | Travels | Who ever holds it |
|---|---|---|---|
| Join code `cpj_` | Site, on Add router | In the file | Site keeps only its hash. One use, 60 min, bound to one lodge and one tunnel address. |
| Router WireGuard private key | Router | Never leaves | Router |
| Router WireGuard public key | Router | Router > site (join call, HTTPS) > worker > root helper | Public anyway |
| API certificate fingerprint | Router | Router > site (join call) > worker, which checks it against the cert it sees over the tunnel | Public anyway |
| API password (cesspro-api) | Router | Router > worker **only inside the tunnel** (see "join door") | Router, worker state file |
| Router key `cra_` | Site, when the join call is accepted | Site > worker (worker-token call, shown once, hash kept) > router's cesspro-key script over the tunnel (existing push_key) | Site hash, worker, router. No person sees it. |

So the site never learns the API password, and no person ever sees the router key or the API password.

### Join door

The worker opens a tiny HTTP listener on `10.77.0.1:8099` (tunnel address only, never public) **only while a
join is pending**, and accepts exactly one POST from exactly the pending router's tunnel address, within 15 minutes.
Then it closes the socket. The router sends its API password there with `/tool fetch` once the tunnel handshake is
up. Plain HTTP is fine inside WireGuard: the tunnel is encrypted and the peer is the only holder of its private key.
Server firewall: one INPUT rule, `-i wg0 -s 10.77.0.0/24 -d 10.77.0.1 -p tcp --dport 8099 -j ACCEPT`.

(Rejected alternative: router sends the password to the site encrypted. RouterOS script has no public-key
encryption, and anything the site puts in the file the site also knows.)

## Pieces

**Site**
- Migration: `router_joins` (lodge_id, tunnel address unique while open, code hash, expires_at, used_at, status,
  wg_public_key, cert_sha256, router serial/board/identity, made_by, error). Tunnel address picked from the free
  pool. `routers` gets `tunnel_address`.
- Add router page action (requireLordAdmin): makes the code, returns the file once. File = the reviewed body
  `routeros/cesspro-join.rsc` with five values on its first lines: site URL, join code, tunnel address, server
  endpoint, server WireGuard public key (the last two from env, both public). The panel shows the body's sha256 so
  it can be checked against the reviewed commit.
- `POST /api/router/join` (auth: join code). Checks code hash, unused, unexpired, values well formed; stores the
  public key, fingerprint and serial; makes the router key (hash only kept) and sets the worker flag "j". One use:
  a second call with the same code fails. Rate limited.
- `GET /api/worker/joins` and `POST /api/worker/joins/<id>` (auth: worker token). The worker collects pending joins
  (the cra_ key is handed over once, then cleared) and reports each step and the final result.
- Panel status line per join, and **Remove router** (Lord admin, two-tap confirm): revokes the router key, asks the
  worker to drop the peer and the hostname.

**Router: `routeros/cesspro-join.rsc`** (one file, fixed body)
- The same steps as today's `cesspro-tunnel.rsc` (leftover pre-check, WireGuard, tunnel-only firewall, local CA
  and API cert, www-ssl on 8443 limited to 10.77.0.0/24, cesspro-api user limited to 10.77.0.1/32), then the agent
  install (same body as `cesspro-agent.rsc`), then the join call, the wait for the handshake, and the POST of the
  API password to the join door. It prints only "joined" or a plain error. It never prints the password.
- On any failure after the first change it runs the same removals as `cesspro-tunnel-undo.rsc`, so a second try
  starts clean.

**Oracle server**
- Worker: on flag "j", collects joins; writes a non-secret request (name, slug, address, public key) into
  `/var/lib/cesspro/joins/`; opens the join door; checks the router's cert over the tunnel against the reported
  fingerprint and pins the PEM; saves the new router (secrets included) to `/var/lib/cesspro/state/routers/<slug>.json`
  (mode 600, worker user); starts serving it without a restart; pushes the cra_ key; reports "joined".
  worker.json stays as it is for the first four routers.
- Root helper `cesspro-join-helper` (systemd path unit, root, no network): reads only those non-secret requests,
  checks every value (name and slug patterns, address in the pool and unused, WireGuard key pattern), adds the peer
  to wg0.conf the same way add-peer.sh does, rebuilds the cloudflared config from worker.json plus the state folder,
  and restarts cloudflared. It never reads a secret, and it refuses anything malformed. Removal works the same way.
- DNS: one wildcard record `router-*.cesspronet.com` pointing at the tunnel, made once. The Access app already
  covers `router-*`, so a new router needs no DNS or Access step.

## Limits and choices for Gilfoyle

1. Tunnel pool widens from .11-.19 to .11-.99 (only five addresses are left). Every pattern that checks it changes
   together (worker, add-peer.sh, add-router.py, make-cloudflared-config.py, backup-setup.sh).
2. Not in this build: weekly backups for new routers (backup-setup.sh still needs a Bastion session) and closing
   telnet, ftp and api on the new router (that locks access, so CLEMENCE's yes first). Both stay manual.
3. A stolen unused join file lets a stranger's device join as that lodge within the hour. Its tunnel peer reaches
   only the join door and the API. The panel shows the serial and board of what joined, and Remove router undoes it.
   Option: Paschal types the last 4 characters of the router's serial number on Add router, and a join from any
   other serial is refused. One more field, much safer. Recommended.
4. The site makes the cra_ key and hands it to the worker once over the worker-token call. That puts the worker
   token one step closer to router control than today (it already can send commands as every router).
5. Going live: site change (CLEMENCE's yes), install on the Oracle server (CLEMENCE's yes, hashes checked), the
   wildcard DNS record (CLEMENCE's yes). First real use at the next new lodge, with Muse watching.
