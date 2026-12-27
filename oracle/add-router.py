#!/usr/bin/env python3
"""Add one lodge router to /etc/cesspro/worker.json without hand-editing JSON.

    sudo python3 -I add-router.py "Lospino D" 10.77.0.12 lospino-d.pem <cert sha256 the router printed>
    sudo python3 -I add-router.py --set-key "Lospino D"     (after making a new router key in the panel)
    sudo python3 -I add-router.py --set-password "OKC"      (the API password saved for a router is wrong)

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


def ask_password():
    password = getpass.getpass('API password the router printed (not shown): ').strip()
    if not re.match(r'^[A-Za-z0-9]{32}$', password):
        fail('the API password should be the 32 letters and digits the router printed')
    return password


def ask_token():
    token = getpass.getpass('Router key cra_... from the panel (not shown): ').strip()
    if not re.match(r'^cra_[A-Za-z0-9_-]{20,100}$', token):
        fail('the router key should start with cra_')
    return token


def write(cfg):
    """Write worker.json in one step, mode 600 before any secret goes in."""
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


def set_key(name):
    """Replace one router's cra_ key (after a new key was made in the panel). Nothing else changes."""
    with open(CONF, encoding='utf-8') as f:
        cfg = json.load(f)
    found = [r for r in cfg.get('routers', []) if r.get('name') == name]
    if len(found) != 1:
        fail(name + ' is not in worker.json exactly once')
    token = ask_token()
    if token == found[0].get('router_token'):
        fail('that is the same key as before')
    found[0]['router_token'] = token
    write(cfg)
    print('new router key saved for ' + name + '; restart the worker')


def set_password(name):
    """Replace one router's API password (when the saved one is wrong). Nothing else changes."""
    with open(CONF, encoding='utf-8') as f:
        cfg = json.load(f)
    found = [r for r in cfg.get('routers', []) if r.get('name') == name]
    if len(found) != 1:
        fail(name + ' is not in worker.json exactly once')
    password = ask_password()
    if password == found[0].get('api_password'):
        fail('that is the same password as before')
    found[0]['api_password'] = password
    write(cfg)
    print('new API password saved for ' + name + '; restart the worker')


def main():
    if os.geteuid() != 0:
        fail('run with sudo')
    if len(sys.argv) == 3 and sys.argv[1] == '--set-key':
        return set_key(sys.argv[2])
    if len(sys.argv) == 3 and sys.argv[1] == '--set-password':
        return set_password(sys.argv[2])
    if len(sys.argv) != 5:
        fail('usage: add-router.py "<name>" <10.77.0.11-99> <cert.pem> <cert sha256>')
    name, address, pem_path, expect = sys.argv[1:]
    if not re.match(r'^[A-Za-z0-9 _-]{1,40}$', name):
        fail('name: letters, digits, spaces, - and _ only')
    if not re.match(r'^10\.77\.0\.(1[1-9]|[2-9][0-9])$', address):
        fail('address must be 10.77.0.11-99 (routers only)')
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

    password = ask_password()
    token = ask_token()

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
    write(cfg)
    print('added ' + name + ' at ' + address + '; worker.json now lists ' + str(len(routers)) + ' router(s)')


if __name__ == '__main__':
    main()
