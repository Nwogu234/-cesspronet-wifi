#!/usr/bin/env python3
"""
Plan A discovery: READ-ONLY dump of how a lodge router is set up.

It only sends GET requests to the RouterOS REST API. It cannot change the router.
It writes a JSON file and a plain-English summary per router under plan-a/output/.
Voucher codes and every password/secret are left out of the output: users are only counted per profile.

Needs RouterOS 7.1 or newer with the "www-ssl" (or "www") service reachable from where this runs,
and a router user with the "read", "api" and "rest-api" policies (a read-only group is enough).

  python3 plan-a/discover.py --host 10.10.0.2 --user readonly --name okc-lodge
  python3 plan-a/discover.py --host 192.168.88.1 --user readonly --name bgl-old --http     (no TLS, LAN or tunnel only)

The password is asked for at the prompt (or read from ROUTER_PASSWORD). It is never written anywhere.
"""
import argparse, base64, collections, getpass, json, os, ssl, sys, urllib.error, urllib.request
from datetime import datetime, timezone

READS = [
    "system/identity", "system/resource", "system/routerboard", "system/package", "ip/service",
    "user-manager", "user-manager/profile", "user-manager/limitation", "user-manager/profile-limitation",
    "user-manager/user-profile", "user-manager/user", "user-manager/router",
    "ip/hotspot", "ip/hotspot/profile", "ip/hotspot/user/profile", "ip/hotspot/user",
    "ip/hotspot/walled-garden", "ip/hotspot/walled-garden/ip", "ip/hotspot/active",
    "radius", "interface/wireguard", "system/scheduler", "system/script",
]
SECRET_KEYS = {"password", "secret", "shared-secret", "private-key", "preshared-key", "source", "on-event", "otp-secret"}
# never keep individual voucher users, only counts
COUNT_ONLY = {"user-manager/user": None, "user-manager/user-profile": "profile", "ip/hotspot/user": "profile", "ip/hotspot/active": "server"}


def get(base, path, auth, ctx):
    req = urllib.request.Request(f"{base}/rest/{path}", method="GET", headers={"Authorization": auth})
    try:
        with urllib.request.urlopen(req, timeout=30, context=ctx) as r:
            return json.loads(r.read().decode() or "null")
    except urllib.error.HTTPError as e:
        return {"_error": f"HTTP {e.code}", "_detail": e.read().decode(errors="replace")[:200]}
    except Exception as e:  # unreachable, TLS, timeout
        return {"_error": type(e).__name__, "_detail": str(e)[:200]}


def scrub(v):
    if isinstance(v, list):
        return [scrub(x) for x in v]
    if isinstance(v, dict):
        return {k: ("<hidden>" if k in SECRET_KEYS and x else scrub(x)) for k, x in v.items()}
    return v


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--host", required=True)
    ap.add_argument("--user", required=True)
    ap.add_argument("--name", required=True, help="short lodge name for the output files, e.g. okc-lodge")
    ap.add_argument("--port", type=int)
    ap.add_argument("--http", action="store_true", help="plain HTTP (only on a LAN or inside the tunnel)")
    ap.add_argument("--insecure", action="store_true", help="accept the router's self-signed certificate")
    a = ap.parse_args()

    pw = os.environ.get("ROUTER_PASSWORD") or getpass.getpass(f"Password for {a.user}@{a.host}: ")
    auth = "Basic " + base64.b64encode(f"{a.user}:{pw}".encode()).decode()
    base = f"{'http' if a.http else 'https'}://{a.host}" + (f":{a.port}" if a.port else "")
    ctx = None
    if not a.http:
        ctx = ssl.create_default_context()
        if a.insecure:
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE

    out = {"_meta": {"lodge": a.name, "host": a.host, "taken_at": datetime.now(timezone.utc).isoformat(), "mode": "read-only GET"}}
    for path in READS:
        data = get(base, path, auth, ctx)
        if path == "system/identity" and isinstance(data, dict) and "_error" in data:
            sys.exit(f"Could not read the router: {data['_error']} {data.get('_detail', '')}")
        if path in COUNT_ONLY and isinstance(data, list):
            key = COUNT_ONLY[path]
            counts = collections.Counter((row.get(key) or "(none)") if key else "all" for row in data)
            extra = {}
            if path == "ip/hotspot/user":
                extra["disabled"] = sum(1 for r in data if r.get("disabled") == "true")
            data = {"_count": len(data), "_by": key or "total", "counts": dict(counts), **extra}
        out[path] = scrub(data)
        print(f"  read {path}")

    os.makedirs(os.path.join(os.path.dirname(__file__), "output"), exist_ok=True)
    stem = os.path.join(os.path.dirname(__file__), "output", f"{a.name}-{datetime.now().strftime('%Y%m%d-%H%M')}")
    with open(stem + ".json", "w") as f:
        json.dump(out, f, indent=2)

    def rows(p):
        v = out.get(p)
        return v if isinstance(v, list) else []

    L = [f"# {a.name}: router catalogue", "", f"Taken {out['_meta']['taken_at']} (read-only)", ""]
    ident, res = out.get("system/identity") or {}, out.get("system/resource") or {}
    L += [f"Router: {ident.get('name')} · {res.get('board-name')} · RouterOS {res.get('version')} · uptime {res.get('uptime')}", ""]
    L += ["## User Manager profiles (the products)", ""]
    for p in rows("user-manager/profile"):
        L.append(f"- **{p.get('name')}**: validity {p.get('validity')}, starts-when {p.get('starts-when')}, price {p.get('price')}, "
                 f"shared users {p.get('override-shared-users')}, name-for-users {p.get('name-for-users')}")
    L += ["", "## Limitations (time, data, speed)", ""]
    for p in rows("user-manager/limitation"):
        L.append(f"- **{p.get('name')}**: uptime {p.get('uptime-limit')}, download {p.get('download-limit')}, upload {p.get('upload-limit')}, "
                 f"transfer {p.get('transfer-limit')}, rate rx/tx {p.get('rate-limit-rx')}/{p.get('rate-limit-tx')}")
    L += ["", "## Which limitation belongs to which profile", ""]
    for p in rows("user-manager/profile-limitation"):
        L.append(f"- {p.get('profile')} -> {p.get('limitation')} (weekdays {p.get('weekdays')}, from {p.get('from-time')} till {p.get('till-time')})")
    L += ["", "## Hotspot user profiles (device limits)", ""]
    for p in rows("ip/hotspot/user/profile"):
        L.append(f"- **{p.get('name')}**: shared-users {p.get('shared-users')}, rate-limit {p.get('rate-limit')}, session-timeout {p.get('session-timeout')}, mac-cookie {p.get('add-mac-cookie')}")
    L += ["", "## Hotspot servers", ""]
    for p in rows("ip/hotspot"):
        L.append(f"- {p.get('name')} on {p.get('interface')}, profile {p.get('profile')}, disabled {p.get('disabled')}")
    for p in rows("ip/hotspot/profile"):
        L.append(f"- server profile {p.get('name')}: login-by {p.get('login-by')}, use-radius {p.get('use-radius')}, html {p.get('html-directory')}, dns-name {p.get('dns-name')}")
    L += ["", "## Walled garden (free sites before login)", ""]
    for p in rows("ip/hotspot/walled-garden") + rows("ip/hotspot/walled-garden/ip"):
        L.append(f"- {p.get('action')} host={p.get('dst-host')} addr={p.get('dst-address')} port={p.get('dst-port')} disabled={p.get('disabled')} {p.get('comment') or ''}")
    L += ["", "## Code counts (codes themselves are not recorded)", ""]
    for p in ("user-manager/user", "user-manager/user-profile", "ip/hotspot/user", "ip/hotspot/active"):
        L.append(f"- {p}: {json.dumps(out.get(p))}")
    L += ["", "## Services", ""]
    for p in rows("ip/service"):
        L.append(f"- {p.get('name')}: port {p.get('port')}, disabled {p.get('disabled')}, allowed from {p.get('address') or 'anywhere'}")
    L += ["", "## Scripts and schedules (names only)", ""]
    for p in rows("system/script"):
        L.append(f"- script {p.get('name')} (last run {p.get('last-started')}, runs {p.get('run-count')})")
    for p in rows("system/scheduler"):
        L.append(f"- schedule {p.get('name')} every {p.get('interval')} (next {p.get('next-run')})")
    with open(stem + ".md", "w") as f:
        f.write("\n".join(L) + "\n")
    print(f"\nWrote {stem}.json and {stem}.md")


if __name__ == "__main__":
    main()
