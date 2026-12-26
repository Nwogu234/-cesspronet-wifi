#!/usr/bin/env python3
"""Add one lodge router to /etc/cesspro/worker.json without hand-editing JSON.

    sudo python3 -I add-router.py "Lospino D" 10.77.0.12 lospino-d.pem <cert sha256 the router printed>

It asks for the router's API password and its cra_ router key without showing them, checks the certificate
file against the fingerprint the router printed, refuses duplicates, and writes the file in one step (mode 600).
It prints no secret. No slug is added: backups get their slug later (README "Weekly backups").
"""
import getpass
import hashlib
import json
import os
import re
import ssl
import sys
import tempfile

CONF = '/etc/cesspro/worker.json'


def fail(msg):
    sys.exit('add-router: ' + msg + ' (nothing was changed)')


def main():
    if os.geteuid() != 0:
        fail('run with sudo')
    if len(sys.argv) != 5:
        fail('usage: add-router.py "<name>" <10.77.0.11-19> <cert.pem> <cert sha256>')
    name, address, pem_path, expect = sys.argv[1:]
    if not re.match(r'^[A-Za-z0-9 _-]{1,40}$', name):
        fail('name: letters, digits, spaces, - and _ only')
    if not re.match(r'^10\.77\.0\.1[1-9]$', address):
        fail('address must be 10.77.0.11-19 (routers only)')
    expect = expect.replace(':', '').lower()
    if not re.match(r'^[0-9a-f]{64}$', expect):
        fail('the sha256 does not look like 64 hex characters')

    with open(pem_path, encoding='ascii') as f:
        pem = f.read()
    if pem.count('-----BEGIN CERTIFICATE-----') != 1:
        fail('the .pem must hold exactly one certificate')
    got = hashlib.sha256(ssl.PEM_cert_to_DER_cert(pem)).hexdigest()
    if got != expect:
        fail('certificate fingerprint ' + got + ' does not match the one the router printed')
    ssl.create_default_context(cadata=pem)  # the worker loads it the same way; fails here if it is unreadable

    with open(CONF, encoding='utf-8') as f:
        cfg = json.load(f)
    routers = cfg.setdefault('routers', [])
    for r in routers:
        if r.get('address') == address or r.get('name') == name:
            fail(name + ' or ' + address + ' is already in worker.json')

    password = getpass.getpass('API password the router printed (not shown): ').strip()
    if not re.match(r'^[A-Za-z0-9]{32}$', password):
        fail('the API password should be the 32 letters and digits the router printed')
    token = getpass.getpass('Router key cra_... from the panel (not shown): ').strip()
    if not re.match(r'^cra_[A-Za-z0-9_-]{20,100}$', token):
        fail('the router key should start with cra_')

    routers.append({
        'name': name,
        'address': address,
        'port': 8443,
        'api_user': 'cesspro-api',
        'api_password': password,
        'router_token': token,
        'cert_sha256': got,
        'cert_pem': pem,
    })
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(CONF), prefix='.worker.json.')
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            json.dump(cfg, f, indent=2)
            f.write('\n')
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, CONF)
    except BaseException:
        os.unlink(tmp)
        raise
    print('added ' + name + ' at ' + address + '; worker.json now lists ' + str(len(routers)) + ' router(s)')


if __name__ == '__main__':
    main()
