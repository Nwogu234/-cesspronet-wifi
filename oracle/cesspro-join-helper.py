#!/usr/bin/env python3
"""Root helper for router joins (docs/router-join-design.md). Run by systemd (cesspro-join-helper.path/.timer), never by hand.

The worker runs without root, so it cannot add WireGuard peers or firewall rules. For each joining router it writes
non-secret request files into /var/lib/cesspro/joins/ (its own folder, inside the root-owned /var/lib/cesspro):

    <slug>.peer   {"slug", "address", "public_key", "door": true|false, "remove": true|false}
    <slug>.host   {"slug", "address", "cert_pem"}          (after the cert was checked; for the "Open router" hostname)

This helper reads only those files (never the worker's state folder, never a secret), checks every value, and makes the
server match them:
  - WireGuard: one [Peer] per request, marked "# cesspro-join <slug>", AllowedIPs exactly one /32 in 10.77.0.15-.99.
    Every other peer (the four lodges at .11-.14 and any added by hand) comes through byte for byte, or nothing is
    written. A duplicate key or address is refused. wg0.conf is written atomically, then applied with wg syncconf.
  - Door rule: while "door" is true, one INPUT rule lets that one address reach 10.77.0.1:8099 (the worker's join door).
    Every other door rule is taken away. Nothing else is opened for a new peer: no SSH, no FORWARD rule.
  - cloudflared: the config is rebuilt from worker.json plus the .host files of present peers, and cloudflared is
    restarted only if it changed.
It answers in /var/lib/cesspro/joins-done/<slug>.json (root-owned, readable): peer present/absent, door, host, error.
"""
import hashlib
import importlib.util
import json
import os
import pwd
import re
import ssl
import stat
import subprocess
import sys
import tempfile
import time

BASE = '/var/lib/cesspro'
REQ = BASE + '/joins'
DONE = BASE + '/joins-done'
WG_CONF = '/etc/wireguard/wg0.conf'
CF_CONFIG = '/etc/cesspro/cloudflared/config.yml'
WORKER_USER = 'cesspro-worker'

SLUG = re.compile(r'^[a-z0-9][a-z0-9-]{0,39}$')
FILE = re.compile(r'^([a-z0-9][a-z0-9-]{0,39})\.(peer|host)$')
ADDRESS = re.compile(r'^10\.77\.0\.(1[5-9]|[2-9][0-9])$')
WG_KEY = re.compile(r'^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$')
MARK = '# cesspro-join '
DOOR_COMMENT = 'cesspro-join-door'
MAX_BYTES = 16384


class Refused(Exception):
    pass


# ------------------------------------------------------------------ reading requests safely

def check_dirs(base, req, worker_uid):
    """The folder above is root's, the request folder is the worker's and no one else can write either."""
    b = os.lstat(base)
    if not stat.S_ISDIR(b.st_mode) or b.st_uid != 0 or b.st_mode & 0o022:
        raise Refused(base + ' must be a root-owned folder nobody else can write')
    r = os.lstat(req)
    if not stat.S_ISDIR(r.st_mode) or r.st_uid != worker_uid or r.st_mode & 0o077:
        raise Refused(req + ' must be a folder of the worker user, mode 700')


def read_request(req, name, worker_uid):
    """One plain file of the worker's: no symlink, no hard link, small, JSON object."""
    fd = os.open(os.path.join(req, name), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid != worker_uid or st.st_nlink != 1 or st.st_size > MAX_BYTES:
            raise Refused(name + ': not a small plain file of the worker')
        raw = os.read(fd, MAX_BYTES + 1)
    finally:
        os.close(fd)
    if len(raw) > MAX_BYTES:
        raise Refused(name + ': too big')
    v = json.loads(raw.decode('ascii'))
    if not isinstance(v, dict):
        raise Refused(name + ': not an object')
    return v


def load_requests(req, worker_uid):
    """{slug: {"peer": {...} or None, "host": {...} or None, "error": str or None}}"""
    out = {}
    for name in sorted(os.listdir(req)):
        m = FILE.match(name)
        if not m:
            continue  # the worker's temp files start with "."; anything else is ignored
        slug, kind = m.group(1), m.group(2)
        slot = out.setdefault(slug, {'peer': None, 'host': None, 'error': None})
        try:
            v = read_request(req, name, worker_uid)
            if v.get('slug') != slug:
                raise Refused(name + ': slug does not match the file name')
            if not ADDRESS.match(str(v.get('address', ''))):
                raise Refused(name + ': address must be one of 10.77.0.15-99')
            if kind == 'peer':
                if not WG_KEY.match(str(v.get('public_key', ''))):
                    raise Refused(name + ': not a WireGuard public key')
                if not isinstance(v.get('door', False), bool) or not isinstance(v.get('remove', False), bool):
                    raise Refused(name + ': door and remove must be true or false')
            else:
                pem = v.get('cert_pem', '')
                if not isinstance(pem, str) or pem.count('-----BEGIN CERTIFICATE-----') != 1 or not re.fullmatch(r'[\x20-\x7e\n]+', pem):
                    raise Refused(name + ': needs exactly one certificate')
                ssl.PEM_cert_to_DER_cert(pem)  # throws if unreadable
            slot[kind] = v
        except (Refused, OSError, ValueError, UnicodeDecodeError) as e:
            slot['error'] = str(e)[:200] if isinstance(e, Refused) else name + ': unreadable'
    return out


# ------------------------------------------------------------------ wg0.conf

def split_conf(text):
    """Header (up to the first [Peer]) and each peer section, as exact text."""
    starts = [m.start() for m in re.finditer(r'^\[Peer\][ \t]*$', text, re.M)]
    if not starts:
        return text, []
    secs = [text[a:b] for a, b in zip(starts, starts[1:] + [len(text)])]
    return text[:starts[0]], secs


def peer_facts(sec):
    key = re.findall(r'^\s*PublicKey\s*=\s*(\S+)\s*$', sec, re.M)
    ips = re.findall(r'^\s*AllowedIPs\s*=\s*(.+?)\s*$', sec, re.M)
    addrs = [a.strip() for line in ips for a in line.split(',')]
    lines = sec.split('\n')
    slug = lines[1][len(MARK):].strip() if len(lines) > 1 and lines[1].startswith(MARK) else None
    return {'key': key[0] if len(key) == 1 else None, 'addrs': addrs, 'slug': slug}


def peer_block(slug, key, address):
    return '[Peer]\n' + MARK + slug + '\nPublicKey = ' + key + '\nAllowedIPs = ' + address + '/32\n'


def plan_conf(text, requests):
    """New wg0.conf text, and per slug what happened. Raises Refused if the file itself looks wrong."""
    header, secs = split_conf(text)
    if '[Interface]' not in header:
        raise Refused('wg0.conf has no [Interface] before its peers')
    kept, managed = [], {}
    for s in secs:
        f = peer_facts(s)
        if f['slug'] is not None:
            if not SLUG.match(f['slug']) or f['slug'] in managed or not f['key'] or f['addrs'] == [] or len(f['addrs']) != 1:
                raise Refused('a cesspro-join peer in wg0.conf looks wrong; fix it by hand')
            managed[f['slug']] = {'key': f['key'], 'address': f['addrs'][0].removesuffix('/32')}
        else:
            kept.append((s, f))
    used_keys = {f['key'] for _, f in kept if f['key']}
    used_addrs = {a.removesuffix('/32') for _, f in kept for a in f['addrs']}

    result, want = {}, {}
    # 1. Peers this helper added stay, unless their removal is asked for. A bad or different request never changes them.
    for slug, m in sorted(managed.items()):
        r = requests.get(slug)
        p = r.get('peer') if r else None
        if r and not r.get('error') and p and p.get('remove'):
            continue
        if r and r.get('error'):
            result[slug] = r['error']
        elif p and (p['public_key'] != m['key'] or p['address'] != m['address']):
            result[slug] = 'a different peer for this lodge is still there; remove it first'
        if m['key'] in used_keys or m['address'] in used_addrs:
            raise Refused('a cesspro-join peer has the key or address of another peer; fix wg0.conf by hand')
        used_keys.add(m['key'])
        used_addrs.add(m['address'])
        want[slug] = m
    # 2. New peers, one at a time in name order; a key or address already in use is refused.
    for slug, r in sorted(requests.items()):
        if slug in managed:
            continue
        p = r.get('peer')
        if r.get('error'):
            result[slug] = r['error']
            continue
        if p is None or p.get('remove'):
            continue
        if p['public_key'] in used_keys or p['address'] in used_addrs:
            result[slug] = 'key or address already used by another peer'
            continue
        used_keys.add(p['public_key'])
        used_addrs.add(p['address'])
        want[slug] = {'key': p['public_key'], 'address': p['address']}

    out = header
    for s, _ in kept:
        if not out.endswith('\n'):
            out += '\n'
        out += s
    for slug in sorted(want):
        if not out.endswith('\n'):
            out += '\n'
        if not out.endswith('\n\n'):
            out += '\n'  # one blank line between peers, so a second run gives the same text
        out += peer_block(slug, want[slug]['key'], want[slug]['address'])
    # The peers set up by hand must come through byte for byte, in their order, and nothing else may change.
    pos = len(header)
    if not out.startswith(header):
        raise Refused('header changed')
    for s, _ in kept:
        i = out.find(s, pos)
        if i < 0:
            raise Refused('an existing peer would change; nothing written')
        pos = i + len(s)
    if out.count('[Peer]') != len(kept) + len(want):
        raise Refused('peer count is wrong; nothing written')
    present = {slug: want[slug] for slug in want}
    return out, present, result


def write_atomic(path, text, mode):
    d = os.path.dirname(path)
    fd, tmp = tempfile.mkstemp(dir=d, prefix='.cesspro-')
    try:
        os.fchmod(fd, mode)
        with os.fdopen(fd, 'w', encoding='ascii') as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
        dfd = os.open(d, os.O_RDONLY)
        try:
            os.fsync(dfd)
        finally:
            os.close(dfd)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def apply_wg(run):
    stripped = run(['wg-quick', 'strip', 'wg0'], capture=True)
    run(['wg', 'syncconf', 'wg0', '/dev/stdin'], data=stripped)


# ------------------------------------------------------------------ door rules

def door_spec(address):
    return ['-i', 'wg0', '-s', address + '/32', '-d', '10.77.0.1/32', '-p', 'tcp', '-m', 'tcp', '--dport', '8099',
            '-m', 'comment', '--comment', DOOR_COMMENT, '-j', 'ACCEPT']


def current_doors(rules_text):
    out = set()
    for line in rules_text.split('\n'):
        if DOOR_COMMENT in line:
            m = re.search(r'-s (10\.77\.0\.\d{1,3})/32', line)
            if m:
                out.add(m.group(1))
    return out


def plan_doors(have, want):
    return sorted(want - have), sorted(have - want)


# ------------------------------------------------------------------ main

def runner(args, capture=False, data=None):
    p = subprocess.run(args, input=data, capture_output=True, text=True, timeout=60)
    if p.returncode != 0:
        raise Refused(args[0] + ' failed: ' + (p.stderr or '').strip()[:160])
    return p.stdout if capture else None


def cloudflared(present_hosts, run):
    """Rebuild the cloudflared config from worker.json plus the hosts of present peers; restart only if it changed."""
    if not os.path.exists(CF_CONFIG):
        return False
    with open(CF_CONFIG, encoding='ascii') as f:
        m = re.match(r'^tunnel: ([0-9a-f-]{36})$', f.readline().strip())
        before = f.read()
    if not m:
        raise Refused('cloudflared config has no tunnel line')
    spec = importlib.util.spec_from_file_location('mcc', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'make-cloudflared-config.py'))
    mcc = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mcc)
    mcc.write_config(m.group(1), extra=present_hosts, quiet=True)
    with open(CF_CONFIG, encoding='ascii') as f:
        f.readline()
        after = f.read()
    if after != before:
        run(['systemctl', 'restart', 'cesspro-cloudflared'])
        return True
    return False


def main():
    if os.geteuid() != 0:
        sys.exit('run by systemd as root')
    worker_uid = pwd.getpwnam(WORKER_USER).pw_uid
    check_dirs(BASE, REQ, worker_uid)
    os.makedirs(DONE, mode=0o755, exist_ok=True)
    requests = load_requests(REQ, worker_uid)
    with open(WG_CONF, encoding='ascii') as f:
        text = f.read()
    new, present, result = plan_conf(text, requests)
    if new != text:
        write_atomic(WG_CONF, new, 0o600)
        apply_wg(runner)
    want_doors = {present[s]['address'] for s, r in requests.items()
                  if s in present and r.get('peer') and r['peer'].get('door') and not r['peer'].get('remove') and not result.get(s)}
    add, drop = plan_doors(current_doors(runner(['iptables', '-S', 'INPUT'], capture=True)), want_doors)
    for a in drop:
        runner(['iptables', '-D', 'INPUT'] + door_spec(a))
    for a in add:
        runner(['iptables', '-I', 'INPUT', '1'] + door_spec(a))
    hosts = []
    for s, r in sorted(requests.items()):
        h = r.get('host')
        if h and s in present and present[s]['address'] == h['address'] and not result.get(s):
            hosts.append((s, h['address'], h['cert_pem']))
    host_err = None
    try:
        cloudflared(hosts, runner)
    except (Exception, SystemExit) as e:  # a bad hostname never undoes the tunnel; say so
        host_err = 'cloudflared: ' + str(e)[:160]
    for s, r in requests.items():
        p = present.get(s)
        write_atomic(os.path.join(DONE, s + '.json'), json.dumps({
            'slug': s,
            'peer': 'present' if p else 'absent',
            'public_key': p['key'] if p else None,
            'address': p['address'] if p else None,
            'door': bool(p) and p['address'] in want_doors,
            'host': any(h[0] == s for h in hosts),
            'error': result.get(s) or host_err,
            'at': int(time.time()),
        }) + '\n', 0o644)
    for name in os.listdir(DONE):
        m = re.match(r'^([a-z0-9-]+)\.json$', name)
        if m and m.group(1) not in requests and m.group(1) not in present:
            os.unlink(os.path.join(DONE, name))


if __name__ == '__main__':
    try:
        main()
    except Refused as e:
        sys.exit('cesspro-join-helper refused: ' + str(e))
