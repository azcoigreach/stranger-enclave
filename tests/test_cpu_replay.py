"""Regression coverage for the stock CPU replay evidence checker."""
import importlib.util
from pathlib import Path
import unittest


spec = importlib.util.spec_from_file_location('cpu_check', Path(__file__).resolve().parents[1] / 'tools/check-cpu.py')
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)


def fixture():
    rows = [dict(t=t, hit=0) for t in range(1, 1501)]
    rows[901]['hit'] = 1
    rows[1000]['siege'] = 'PROTECT_ASSETS'
    rows[1001].update(hit=2, siege='VERIFYING_CLEARANCE')
    rows[1026]['siege'] = 'FRESH_SAFE_ROUTE'
    return rows


class TestMovementEvidence(unittest.TestCase):
    def test_weighted_cost_includes_stalls_and_skips_reset(self):
        rows = [dict(t=1, cold=True),
                dict(t=2, movement=dict(tick=1, cpu=4, requested=3, resolved=2)),
                dict(t=3, cold=True),
                dict(t=4, movement=dict(tick=3, cpu=2, requested=1, resolved=0))]
        self.assertEqual(checker.movement_cost(rows), dict(
            transitions=2, requested=4, resolved=2, cpu=6, cpuPerMovedCreep=3))
        rows[1]['movement']['resolved'] = 0
        self.assertIsNone(checker.movement_cost(rows)['cpuPerMovedCreep'])
        self.assertIsNone(checker.movement_cost([dict(t=1), dict(t=2)]))

    def test_reject_inconsistent_counts_and_missing_transitions(self):
        rows = [dict(t=1), dict(t=2, movement=dict(tick=1, cpu=1, requested=1, resolved=2))]
        with self.assertRaises(AssertionError):
            checker.movement_cost(rows)
        rows[1]['movement']['resolved'] = 1
        with self.assertRaises(AssertionError):
            checker.movement_cost(rows + [dict(t=3)])


class TestDefenseEvidence(unittest.TestCase):
    def test_regional_response(self):
        checker.verify_defense(fixture(), True)

    def test_missing_raid_or_siege_response_fails(self):
        for index, key in [(901, 'hit'), (1000, 'siege'), (1001, 'hit'),
                           (1001, 'siege'), (1026, 'siege')]:
            with self.subTest(index=index, key=key):
                rows = fixture()
                del rows[index][key]
                with self.assertRaises(AssertionError):
                    checker.verify_defense(rows, True)

    def test_out_of_order_clearance_fails(self):
        rows = fixture()
        rows[1001]['siege'], rows[1026]['siege'] = rows[1026]['siege'], rows[1001]['siege']
        with self.assertRaises(AssertionError):
            checker.verify_defense(rows, True)

    def test_legacy_reason_only_accepted_for_legacy_bot(self):
        rows = fixture()
        rows[1000]['siege'] = 'NO_AFFORDABLE_COUNTER'
        checker.verify_defense(rows, False)
        with self.assertRaises(AssertionError):
            checker.verify_defense(rows, True)
        with self.assertRaises(AssertionError):
            checker.verify_defense(fixture(), False)


if __name__ == '__main__':
    unittest.main()
