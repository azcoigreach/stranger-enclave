"""Exercise checkpoint recovery without credentials or network access."""
import json
from pathlib import Path
import runpy
import tempfile
import unittest

tool = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'tools/record-cpu.py'))
record = tool['record']


def window(start, ticks=1500, version='v'):
    return {'from': start, 'to': start + ticks - 1, 'ticks': ticks,
            'version': version, 'shard': 'shard0', 'reason': 'complete',
            'point': 'afterVisuals', 'p95': 123}


def snapshot(*windows, active=None):
    return {'history': {'completed': windows, 'partial': [], 'current': active}}


class Checkpoints(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'cpu.json'

    def poll(self, data, version='v', count=3):
        return record(self.path, 'Player', version, count, lambda: data)

    def test_offline_recovery_rollover_and_idempotent_restart(self):
        first = snapshot(active=window(1, 502))
        first['profile'] = dict(window(1, 10), complete=True, actorRoom='W1N2')
        self.assertEqual(self.poll(first)['status'], 'running')
        def disconnect():
            raise TimeoutError('secret')
        failed = record(self.path, 'Player', 'v', 3, disconnect)
        self.assertEqual(failed['status'], 'failed')
        self.assertNotIn('secret', self.path.read_text())
        self.assertEqual(failed['last'], 502)
        second = snapshot(window(1), window(1501), active=window(3001, 37))
        second['previousProfile'] = first['profile']
        second['profile'] = dict(window(3050, 3), complete=False)
        self.poll(second)
        self.poll(second)
        done = self.poll(snapshot(window(1501), window(3001)))
        self.assertEqual(done['status'], 'complete')
        self.assertEqual([w['from'] for w in done['completed']], [1, 1501, 3001])
        self.assertEqual(len(done['profiles']), 1)
        self.assertEqual(done, self.poll(None))

    def test_missing_history_and_different_build_fail_without_advancing(self):
        self.poll(snapshot(active=window(1, 502)))
        for data, error in [(snapshot(window(1501)), 'gap'),
                            (snapshot(window(1), active=window(1501, 2, 'other')), 'build'),
                            (snapshot(window(1, 7)), 'stale'),
                            (snapshot(window(1, 800)), 'window')]:
            with self.subTest(error=error):
                state = self.poll(data)
                self.assertEqual(state['status'], 'failed')
                self.assertIn(error, state['error'])
                self.assertEqual(json.loads(self.path.read_text())['last'], 502)
        with self.assertRaises(ValueError):
            self.poll(snapshot(window(1)), 'new')

    def test_context_split_is_not_a_full_window(self):
        data = snapshot(window(11), active=window(1511, 2))
        data['history']['partial'] = [dict(window(1, 10), reason='rooms')]
        result = self.poll(data)
        self.assertEqual(len(result['partial']), 1)
        self.assertEqual(len(result['completed']), 1)
        self.assertEqual(result['last'], 1512)
        self.assertEqual(result['status'], 'running')
