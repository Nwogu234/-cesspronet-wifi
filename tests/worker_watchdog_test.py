#!/usr/bin/env python3
"""Tests for the worker's watchdog (oracle/cesspro-worker.py): a stalled main loop ends the process so systemd restarts it.

    python3 -I tests/worker_watchdog_test.py
"""
import os
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
WORKER = os.path.join(HERE, '..', 'oracle', 'cesspro-worker.py')

RUN = '''
import importlib.util, threading, time, sys
spec = importlib.util.spec_from_file_location('worker', sys.argv[1])
W = importlib.util.module_from_spec(spec); spec.loader.exec_module(W)
W.STALL_SECONDS, W.WATCH_EVERY = 1, 0.2
threading.Thread(target=W.watchdog, daemon=True).start()
mode = sys.argv[2]
end = time.monotonic() + 4
while time.monotonic() < end:
    if mode == 'beating':
        W.beat()
    time.sleep(0.1)
print('still running')
'''


def run(mode):
    return subprocess.run([sys.executable, '-I', '-c', RUN, WORKER, mode], capture_output=True, text=True, timeout=30)


class WatchdogTest(unittest.TestCase):
    def test_stalled_loop_exits_75(self):
        r = run('stalled')
        self.assertEqual(r.returncode, 75)
        self.assertIn('stalled for', r.stdout)
        self.assertNotIn('still running', r.stdout)

    def test_beating_loop_keeps_running(self):
        r = run('beating')
        self.assertEqual(r.returncode, 0)
        self.assertIn('still running', r.stdout)


if __name__ == '__main__':
    unittest.main()
