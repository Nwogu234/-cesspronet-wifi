#!/usr/bin/env python3
"""Tests for the worker's join door (oracle/cesspro-worker.py): one POST, right shape, from the joining address only.

    python3 -I tests/join_door_test.py
"""
import http.client
import importlib.util
import os
import socket
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('worker', os.path.join(HERE, '..', 'oracle', 'cesspro-worker.py'))
W = importlib.util.module_from_spec(spec)
spec.loader.exec_module(W)


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


class DoorTest(unittest.TestCase):
    def setUp(self):
        W.DOOR = ('127.0.0.1', free_port())
        W.pending.clear()
        W.pending['j1'] = {'address': '127.0.0.1', 'door_until': time.time() + 60, 'password': None}
        W.door(True)

    def tearDown(self):
        W.door(False)
        W.pending.clear()

    def post(self, body, path='/j'):
        c = http.client.HTTPConnection(*W.DOOR, timeout=5)
        c.request('POST', path, body=body)
        r = c.getresponse()
        return r.status, r.read().decode()

    def test_one_good_post_then_refused(self):
        pw = 'A' * 20 + 'b9' * 6
        self.assertEqual(self.post('x', '/other')[0], 400)
        self.assertEqual(self.post('short1')[0], 400)
        self.assertEqual(self.post('has space ' + pw)[0], 400)
        self.assertEqual(self.post('A' * 300)[0], 400)
        self.assertEqual(self.post(pw), (200, 'ok'))
        self.assertEqual(W.pending['j1']['password'], pw)
        self.assertEqual(self.post(pw)[0], 409)

    def test_closed_window_and_unknown_address(self):
        W.pending['j1']['door_until'] = time.time() - 1
        self.assertEqual(self.post('A' * 32)[0], 403)
        W.pending['j1'].update({'door_until': time.time() + 60, 'address': '10.77.0.15'})
        self.assertEqual(self.post('A' * 32)[0], 403)
        self.assertIsNone(W.pending['j1']['password'])

    def test_get_refused(self):
        c = http.client.HTTPConnection(*W.DOOR, timeout=5)
        c.request('GET', '/j')
        self.assertEqual(c.getresponse().status, 405)


if __name__ == '__main__':
    unittest.main(verbosity=1)
