"""Compare settled work and target churn in two 36-tick private worker worlds."""
import argparse
import json
from pathlib import Path


def check(path):
    rows = [json.loads(line) for line in (path / 'samples.jsonl').read_text().splitlines()]
    assert [r['t'] for r in rows] == list(range(1, 37)), 'incomplete worker replay'
    assert [r['t'] for r in rows if r['cold']] == [1, 5], 'missing VM restart'
    assert not (path / 'errors.log').exists() and not any(r['alerts'] for r in rows)
    stats = {k: sum(r[k] for r in rows) for k in ('probes', 'paths', 'build', 'repair', 'refill')}
    stats['progress'] = rows[-1]['progress']
    stats['salvage'] = max(r['salvage'] for r in rows)
    stats['switches'] = sum(
        method == previous[0] and target != previous[1]
        for left, right in zip(rows, rows[1:])
        for actor, (method, target) in right['targets'].items()
        if (previous := left['targets'].get(actor)))
    stats['activeAfterRestart'] = rows[4]['active']
    return stats


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('candidate', type=Path)
    args = parser.parse_args()
    before, after = check(args.baseline), check(args.candidate)
    print(json.dumps(dict(before=before, after=after)))
    assert after['activeAfterRestart'] >= 3
    assert after['switches'] <= before['switches']
    assert after['probes'] < before['probes']
    for key in ('build', 'repair', 'refill', 'salvage', 'progress'):
        assert after[key] >= before[key] > 0, key
