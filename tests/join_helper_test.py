#!/usr/bin/env python3
"""Tests for oracle/cesspro-join-helper.py: what it refuses, and that existing peers never change.

    python3 -I tests/join_helper_test.py
Runs without root: it uses the helper's pure parts with temporary folders owned by the current user.
"""
import importlib.util
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('helper', os.path.join(HERE, '..', 'oracle', 'cesspro-join-helper.py'))
H = importlib.util.module_from_spec(spec)
spec.loader.exec_module(H)

K1 = 'a' * 42 + 'A='   # the four lodges' keys (shapes only)
K2 = 'b' * 42 + 'E='
NEW = 'c' * 42 + 'I='
NEW2 = 'd' * 42 + 'M='
CONF = """[Interface]
Address = 10.77.0.1/24
ListenPort = 51820
PrivateKey = server-private-key-here
# Peers are added with add-peer.sh

[Peer]
# lospino-d
PublicKey = %s
AllowedIPs = 10.77.0.12/32

[Peer]
# okc
PublicKey = %s
AllowedIPs = 10.77.0.11/32
""" % (K1, K2)

PEM = None


def pem():
    global PEM
    if PEM is None:
        import subprocess
        d = tempfile.mkdtemp()
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '1',
                        '-subj', '/CN=10.77.0.15', '-keyout', os.path.join(d, 'k'), '-out', os.path.join(d, 'c')],
                       check=True, capture_output=True)
        PEM = open(os.path.join(d, 'c')).read()
    return PEM


def req(slug='new-lodge', address='10.77.0.15', key=NEW, door=True, remove=False):
    return {'peer': {'slug': slug, 'address': address, 'public_key': key, 'door': door, 'remove': remove}, 'host': None, 'error': None}


class PlanConf(unittest.TestCase):
    def test_adds_one_peer_and_keeps_others_byte_for_byte(self):
        out, present, result = H.plan_conf(CONF, {'new-lodge': req()})
        self.assertTrue(out.startswith(CONF))
        self.assertIn('[Peer]\n# cesspro-join new-lodge\nPublicKey = ' + NEW + '\nAllowedIPs = 10.77.0.15/32\n', out)
        self.assertEqual(out.count('[Peer]'), 3)
        self.assertEqual(result, {})
        self.assertEqual(present['new-lodge']['address'], '10.77.0.15')

    def test_no_request_changes_nothing(self):
        out, present, _ = H.plan_conf(CONF, {})
        self.assertEqual(out, CONF)
        self.assertEqual(present, {})

    def test_refuses_key_of_existing_lodge(self):
        out, present, result = H.plan_conf(CONF, {'new-lodge': req(key=K1)})
        self.assertEqual(out, CONF)
        self.assertIn('already used', result['new-lodge'])

    def test_refuses_address_of_existing_lodge(self):
        conf = CONF.replace('10.77.0.11/32', '10.77.0.15/32')
        out, _, result = H.plan_conf(conf, {'new-lodge': req()})
        self.assertEqual(out, conf)
        self.assertIn('already used', result['new-lodge'])

    def test_refuses_two_requests_with_same_key_or_address(self):
        out, present, result = H.plan_conf(CONF, {'a-lodge': req('a-lodge'), 'b-lodge': req('b-lodge', '10.77.0.16')})
        self.assertIn('a-lodge', present)
        self.assertNotIn('b-lodge', present)
        self.assertIn('already used', result['b-lodge'])
        out, present, result = H.plan_conf(CONF, {'a-lodge': req('a-lodge'), 'b-lodge': req('b-lodge', key=NEW2)})
        self.assertNotIn('b-lodge', present)

    def test_removal_takes_only_its_own_peer(self):
        added, _, _ = H.plan_conf(CONF, {'new-lodge': req()})
        out, present, _ = H.plan_conf(added, {'new-lodge': req(remove=True)})
        self.assertEqual(out.count('[Peer]'), 2)
        self.assertIn('# lospino-d\nPublicKey = ' + K1, out)
        self.assertIn('# okc\nPublicKey = ' + K2, out)
        self.assertEqual(present, {})

    def test_never_removes_hand_made_peer(self):
        # A removal named like a hand-made peer only matches cesspro-join peers, so the lodge stays.
        out, _, _ = H.plan_conf(CONF, {'okc': req('okc', '10.77.0.11', K2, remove=True)})
        self.assertEqual(out, CONF)

    def test_managed_peer_kept_when_request_differs_or_breaks(self):
        added, _, _ = H.plan_conf(CONF, {'new-lodge': req()})
        out, present, result = H.plan_conf(added, {'new-lodge': req(key=NEW2)})
        self.assertEqual(out, added)
        self.assertIn('remove it first', result['new-lodge'])
        bad = {'new-lodge': {'peer': None, 'host': None, 'error': 'new-lodge.peer: unreadable'}}
        out, present, result = H.plan_conf(added, bad)
        self.assertEqual(out, added)
        self.assertIn('new-lodge', present)

    def test_managed_peer_stays_when_request_file_is_gone(self):
        added, _, _ = H.plan_conf(CONF, {'new-lodge': req()})
        out, present, _ = H.plan_conf(added, {})
        self.assertEqual(out, added)

    def test_refuses_conf_without_interface(self):
        with self.assertRaises(H.Refused):
            H.plan_conf(CONF.replace('[Interface]', '[Nope]'), {})

    def test_refuses_broken_managed_peer(self):
        broken = CONF + '\n[Peer]\n# cesspro-join x\nPublicKey = ' + NEW + '\nAllowedIPs = 10.77.0.15/32, 10.77.0.16/32\n'
        with self.assertRaises(H.Refused):
            H.plan_conf(broken, {})

    def test_last_peer_without_newline_kept_exactly(self):
        conf = CONF.rstrip('\n')
        out, _, _ = H.plan_conf(conf, {'new-lodge': req()})
        self.assertTrue(out.startswith(conf))
        self.assertEqual(out.count('[Peer]'), 3)


class Requests(unittest.TestCase):
    def setUp(self):
        self.base = tempfile.mkdtemp()
        os.chmod(self.base, 0o755)
        self.req = os.path.join(self.base, 'joins')
        os.mkdir(self.req, 0o700)
        self.uid = os.getuid()

    def put(self, name, value, mode=0o600):
        p = os.path.join(self.req, name)
        with open(p, 'w') as f:
            f.write(value if isinstance(value, str) else json.dumps(value))
        os.chmod(p, mode)
        return p

    def peer(self, **kw):
        v = {'slug': 'new-lodge', 'address': '10.77.0.15', 'public_key': NEW, 'door': True, 'remove': False}
        v.update(kw)
        return v

    def load(self):
        return H.load_requests(self.req, self.uid)

    def test_good_request(self):
        self.put('new-lodge.peer', self.peer())
        r = self.load()['new-lodge']
        self.assertIsNone(r['error'])
        self.assertEqual(r['peer']['address'], '10.77.0.15')

    def test_refuses_symlink(self):
        target = os.path.join(self.base, 'elsewhere')
        with open(target, 'w') as f:
            json.dump(self.peer(), f)
        os.symlink(target, os.path.join(self.req, 'new-lodge.peer'))
        self.assertIn('unreadable', self.load()['new-lodge']['error'])

    def test_refuses_hard_link(self):
        p = self.put('new-lodge.peer', self.peer())
        os.link(p, os.path.join(self.base, 'other'))
        self.assertIn('plain file', self.load()['new-lodge']['error'])

    def test_refuses_wrong_owner(self):
        self.put('new-lodge.peer', self.peer())
        self.assertIn('plain file', H.load_requests(self.req, self.uid + 1)['new-lodge']['error'])

    def test_refuses_big_file(self):
        self.put('new-lodge.peer', ' ' * (H.MAX_BYTES + 1))
        self.assertIn('plain file', self.load()['new-lodge']['error'])

    def test_refuses_addresses_outside_pool(self):
        for a in ('10.77.0.11', '10.77.0.14', '10.77.0.1', '10.77.0.100', '10.77.0.15/24', '10.77.1.15', '10.77.0.015'):
            self.put('new-lodge.peer', self.peer(address=a))
            self.assertIn('address', self.load()['new-lodge']['error'], a)

    def test_refuses_bad_key_and_flags(self):
        for kw in ({'public_key': 'x' * 44}, {'public_key': NEW + '\nAllowedIPs = 0.0.0.0/0'}, {'door': 'yes'}, {'remove': 1}):
            self.put('new-lodge.peer', self.peer(**kw))
            self.assertIsNotNone(self.load()['new-lodge']['error'], kw)

    def test_refuses_slug_mismatch(self):
        self.put('new-lodge.peer', self.peer(slug='okc'))
        self.assertIn('slug', self.load()['new-lodge']['error'])

    def test_ignores_other_names(self):
        self.put('.tmp123', self.peer())
        self.put('../x.peer'.replace('/', '_'), self.peer())
        self.put('UPPER.peer', self.peer())
        self.assertEqual(self.load(), {})

    def test_host_file(self):
        self.put('new-lodge.host', {'slug': 'new-lodge', 'address': '10.77.0.15', 'cert_pem': pem()})
        self.assertIsNone(self.load()['new-lodge']['error'])
        self.put('new-lodge.host', {'slug': 'new-lodge', 'address': '10.77.0.15', 'cert_pem': pem() + pem()})
        self.assertIn('exactly one', self.load()['new-lodge']['error'])

    def test_dirs(self):
        H.check_dirs(self.base, self.req, self.uid) if os.getuid() == 0 else None
        os.chmod(self.req, 0o770)
        with self.assertRaises(H.Refused):
            H.check_dirs(self.base, self.req, self.uid)
        with self.assertRaises(H.Refused):  # the folder above must be root's
            os.chmod(self.req, 0o700)
            if os.getuid() != 0:
                H.check_dirs(self.base, self.req, self.uid)
            else:
                raise H.Refused('root runs skip this')


class Doors(unittest.TestCase):
    def test_current_and_plan(self):
        rules = '\n'.join([
            '-P INPUT ACCEPT',
            '-A INPUT -p udp -m udp --dport 51820 -j ACCEPT',
            '-A INPUT -s 10.77.0.15/32 -d 10.77.0.1/32 -i wg0 -p tcp -m tcp --dport 8099 -m comment --comment cesspro-join-door -j ACCEPT',
            '-A INPUT -s 10.77.0.16/32 -d 10.77.0.1/32 -i wg0 -p tcp -m tcp --dport 8099 -m comment --comment cesspro-join-door -j ACCEPT',
            '-A INPUT -s 10.77.0.12/32 -i wg0 -p tcp -m tcp --dport 22 -j ACCEPT',
        ])
        have = H.current_doors(rules)
        self.assertEqual(have, {'10.77.0.15', '10.77.0.16'})
        self.assertEqual(H.plan_doors(have, {'10.77.0.16', '10.77.0.17'}), (['10.77.0.17'], ['10.77.0.15']))

    def test_spec_is_one_address_one_port(self):
        s = H.door_spec('10.77.0.15')
        self.assertIn('10.77.0.15/32', s)
        self.assertEqual(s[s.index('--dport') + 1], '8099')
        self.assertEqual(s[s.index('-d') + 1], '10.77.0.1/32')


class WorkerJsonRead(unittest.TestCase):
    """make-cloudflared-config.py (run as root by the helper) reads worker.json only if it is root's and not writable by others."""
    def setUp(self):
        spec2 = importlib.util.spec_from_file_location('mcc', os.path.join(HERE, '..', 'oracle', 'make-cloudflared-config.py'))
        self.m = importlib.util.module_from_spec(spec2)
        spec2.loader.exec_module(self.m)
        d = tempfile.mkdtemp()
        self.m.CONF, self.m.OUT = os.path.join(d, 'worker.json'), os.path.join(d, 'cf')
        with open(self.m.CONF, 'w') as f:
            json.dump({'routers': []}, f)

    def test_refuses_symlink_and_others_files(self):
        if os.getuid() == 0:
            os.chmod(self.m.CONF, 0o666)
        with self.assertRaises(SystemExit):  # not root's (or, as root, writable by others)
            self.m.write_config('0' * 8 + '-0000-0000-0000-' + '0' * 12, extra=[('new-lodge', '10.77.0.15', pem())], quiet=True)
        link = self.m.CONF + '.link'
        os.symlink(self.m.CONF, link)
        self.m.CONF = link
        with self.assertRaises(SystemExit):
            self.m.write_config('0' * 8 + '-0000-0000-0000-' + '0' * 12, extra=[('new-lodge', '10.77.0.15', pem())], quiet=True)


if __name__ == '__main__':
    unittest.main(verbosity=1)
