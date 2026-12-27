#!/usr/bin/env python3
"""Write /etc/cesspro/cloudflared/config.yml and one pinned cert per router, from /etc/cesspro/worker.json.

    sudo python3 -I make-cloudflared-config.py <tunnel id>

Each router in worker.json gets the hostname router-<slug>.cesspronet.com (slug from its name, e.g.
"Lospino D" -> router-lospino-d), forwarded only to https://<its 10.77.0.x>:8443, trusting only the cert pinned
in worker.json (caPool), checked against its tunnel address (originServerName). Never noTLSVerify. Anything else
gets 404. Prints the hostnames, no secrets. Run it again after add-router.py adds a router, then restart.
Routers that joined with a join file are added by cesspro-join-helper.py, which calls write_config() itself. Note: run
by hand, this writes only the worker.json routers; the helper's next run (within a minute) puts the joined ones back.
"""
import json
import os
import re
import ssl
import stat
import sys
import tempfile
import hashlib

CONF = '/etc/cesspro/worker.json'
OUT = '/etc/cesspro/cloudflared'
DOMAIN = 'cesspronet.com'


def fail(msg):
    sys.exit('make-cloudflared-config: ' + msg + ' (nothing was changed)')


def slug(name):
    s = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')
    if not re.match(r'^[a-z0-9][a-z0-9-]{0,40}$', s):
        fail('cannot make a hostname from ' + repr(name))
    return s


def put(path, text, mode):
    fd, tmp = tempfile.mkstemp(dir=OUT, prefix='.tmp.')
    try:
        os.fchmod(fd, mode)
        with os.fdopen(fd, 'w', encoding='ascii') as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        os.unlink(tmp)
        raise


def write_config(tunnel, extra=(), quiet=False):
    """Config for the routers in worker.json plus `extra` [(slug, address, cert_pem)], from routers that joined with a
    join file (cesspro-join-helper.py passes only checked ones). Everything is checked first, so a bad entry changes nothing."""
    # worker.json holds the first routers' passwords and keys. Run as root (by hand or by cesspro-join-helper.py), so
    # read it only if it is a plain file of root's that nobody else can write. Only name, address and cert are used.
    st = os.lstat(CONF)
    if not stat.S_ISREG(st.st_mode) or st.st_uid != 0 or st.st_mode & 0o022:
        fail(CONF + ' must be a plain root-owned file nobody else can write')
    fd = os.open(CONF, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, encoding='utf-8') as f:
        routers = [{k: r.get(k) for k in ('name', 'address', 'cert_pem', 'cert_sha256')} for r in json.load(f).get('routers', [])]
    if not routers and not extra:
        fail('no routers in worker.json')
    plan = []
    seen = set()
    addrs = set()
    for r in routers:
        addr = str(r.get('address', ''))
        if not re.match(r'^10\.77\.0\.(1[1-9]|[2-9][0-9])$', addr):
            fail('router address ' + repr(addr) + ' is not 10.77.0.11-99')
        pem = r.get('cert_pem', '')
        if pem.count('-----BEGIN CERTIFICATE-----') != 1:
            fail(r.get('name', '?') + ' has no single pinned cert')
        if hashlib.sha256(ssl.PEM_cert_to_DER_cert(pem)).hexdigest() != r.get('cert_sha256', '').replace(':', '').lower():
            fail(r.get('name', '?') + ': the cert does not match its pinned fingerprint')
        plan.append((slug(r['name']), addr, pem))
    for s, addr, pem in extra:
        if not re.match(r'^[a-z0-9][a-z0-9-]{0,39}$', s) or not re.match(r'^10\.77\.0\.(1[5-9]|[2-9][0-9])$', addr):
            fail('joined router ' + repr(s) + ' has a bad name or address')
        if pem.count('-----BEGIN CERTIFICATE-----') != 1:
            fail(s + ' has no single pinned cert')
        ssl.PEM_cert_to_DER_cert(pem)
        plan.append((s, addr, pem))
    for s, addr, _ in plan:
        if s in seen:
            fail('two routers make the same hostname ' + s)
        if addr in addrs:
            fail('two routers have the address ' + addr)
        seen.add(s)
        addrs.add(addr)
    os.makedirs(OUT, mode=0o755, exist_ok=True)
    lines = ['tunnel: ' + tunnel, 'ingress:']
    for s, addr, pem in plan:
        ca = os.path.join(OUT, s + '.pem')
        put(ca, pem if pem.endswith('\n') else pem + '\n', 0o644)
        host = 'router-' + s + '.' + DOMAIN
        lines += [
            '  - hostname: ' + host,
            '    service: https://' + addr + ':8443',
            '    originRequest:',
            '      caPool: ' + ca,
            '      originServerName: ' + addr,
            '      noTLSVerify: false',
        ]
        if not quiet:
            print(host + ' -> ' + addr + ':8443')
    lines += ['  - service: http_status:404', '']
    put(os.path.join(OUT, 'config.yml'), '\n'.join(lines), 0o644)
    if not quiet:
        print('wrote ' + OUT + '/config.yml; restart cesspro-cloudflared')


def main():
    if os.geteuid() != 0:
        fail('run with sudo')
    if len(sys.argv) != 2 or not re.match(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', sys.argv[1]):
        fail('usage: make-cloudflared-config.py <tunnel id, the uuid cloudflared printed>')
    write_config(sys.argv[1])


if __name__ == '__main__':
    main()
