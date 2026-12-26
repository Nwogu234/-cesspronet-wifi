#!/usr/bin/env python3
"""Make a copy of cesspro-agent.rsc with this router's key in it, without sed and without showing the key.

    python3 -I fill-agent-key.py cesspro-agent.rsc lospino-d-agent.rsc

It refuses unless the input is the reviewed agent (its sha256 below), with the placeholder exactly once. It asks
for the cra_ key without showing it, writes the filled copy readable by you only, and prints no part of the key.
Upload the copy to the router, /import it, then delete the copy from the router's Files and from this computer.
"""
import getpass
import hashlib
import os
import re
import sys

REVIEWED_SHA256 = '80d758ad1dfa2847a063bf7f3d86df110d7c23611cec19cfeb7214e1935b360d'  # cesspro-agent.rsc at 9d07443
PLACEHOLDER = b'PASTE_ROUTER_KEY_HERE'


def fail(msg):
    sys.exit('fill-agent-key: ' + msg + ' (nothing was written)')


def main():
    if len(sys.argv) != 3:
        fail('usage: fill-agent-key.py cesspro-agent.rsc <filled copy>')
    src, out = sys.argv[1:]
    with open(src, 'rb') as f:
        data = f.read()
    if hashlib.sha256(data).hexdigest() != REVIEWED_SHA256:
        fail(src + ' is not the reviewed agent script (sha256 differs)')
    if data.count(PLACEHOLDER) != 1:
        fail('the placeholder must appear exactly once')
    if os.path.exists(out):
        fail(out + ' already exists')
    key = getpass.getpass('Router key cra_... from the panel (not shown): ').strip()
    if not re.match(r'^cra_[A-Za-z0-9_-]{20,100}$', key):
        fail('the router key should start with cra_ and hold only letters, digits, - and _')
    fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(data.replace(PLACEHOLDER, key.encode()))
    print('wrote ' + out + ' (key filled in, not shown). Delete it after the import.')


if __name__ == '__main__':
    main()
