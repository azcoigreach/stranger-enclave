"""Compare the identical two-container private scenario before and after #158."""
import argparse
import json
from pathlib import Path


def check(path, candidate):
    rows = [json.loads(line) for line in (path / 'samples.jsonl').read_text().splitlines()]
    assert [r['t'] for r in rows] == list(range(1, 37)), 'expected 36 continuous ticks'
    assert [r['t'] for r in rows if r['cold']] == [1, 5], 'missing in-transit restart'
    assert not (path / 'errors.log').exists() and not any(r['alerts'] for r in rows)
    deliveries = [r['t'] for r in rows if r['delivered']]
    assert [r['delivered'] for r in rows if r['delivered']] == [50, 50]
    assert rows[0]['stock'] == 100 and rows[-1]['stock'] == 0
    stats = dict(deliveries=deliveries, gatherProbes=sum(r['gatherProbes'] for r in rows),
                 searches=sum(r['searches'] for r in rows))
    if candidate:
        reports = [r['tasks'] for r in rows]
        assert all(r['reserved'] <= row['stock'] for r, row in zip(reports, rows))
        assert reports[4]['active'] == 2 and reports[4]['reserved'] == 100
        assert reports[-1]['active'] == reports[-1]['reserved'] == 0
        # Two withdrawals end before either of the two refill trips arrives.
        empty = reports[next(i for i, r in enumerate(rows) if not r['stock'])]
        assert empty['last']['type'] == 'WITHDRAW' and empty['reasons'] == {'COMPLETE': 2}
        assert empty['reserved'] == 0 and empty['active'] == 2
        assert reports[-1]['last']['type'] == 'REFILL'
        assert reports[-1]['acquired'] == 4 and reports[-1]['reasons'] == {'COMPLETE': 4}
        stats['peakBytes'] = max(r['bytes'] for r in reports)
        stats['finalBytes'] = reports[-1]['bytes']
    return stats


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('candidate', type=Path)
    args = parser.parse_args()
    before = check(args.baseline, False)
    after = check(args.candidate, True)
    assert after['gatherProbes'] == 2 < before['gatherProbes']
    assert after['deliveries'][-1] <= before['deliveries'][-1]
    print(json.dumps(dict(before=before, after=after)))
