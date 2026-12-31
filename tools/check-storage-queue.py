"""Compare #207 storage runs. Supply baseline and candidate parent directories."""
import json
from pathlib import Path
from statistics import mean
import sys


def read(parent, variant):
    folder = Path(parent) / variant
    assert not (folder / 'errors.log').exists()
    rows = [json.loads(line) for line in (folder / 'samples.jsonl').read_text().splitlines()]
    assert [r['t'] for r in rows] == list(range(1, 52))
    assert [r['t'] for r in rows if r['cold']] == [1, 6]
    assert sum(r['delivered'] for r in rows) == 400
    receipt = next(r['t'] for r in rows if r['delivered'])
    print(variant, 'receipt', receipt, 'progress', rows[-1]['progress'],
          'mean CPU', round(mean(r['cpu'] for r in rows), 3))
    return rows


def recovered(rows):
    assert rows[2]['delivered'] == 400
    assert rows[2]['positions'][4][4] == 300
    assert any(r['hub'] for r in rows[5:]) and any(r['link'] for r in rows[5:])
    assert rows[-1]['progress'] > 0
    assert all(max(abs(x-39), abs(y-13)) > 1 for x, y, *_ in rows[-1]['positions'][:3])


if __name__ == '__main__':
    base, candidate = sys.argv[1:]
    control = read(base, 'healthy')
    healthy = read(candidate, 'healthy')
    recovered(control)
    recovered(healthy)
    for prior, current in zip(control, healthy):
        assert all(prior[k] == current[k] for k in ('bank', 'hub', 'link', 'delivered', 'progress'))
    for order in ('blocked', 'reverse'):
        old = read(base, order)
        assert old[-1]['progress'] == 0 and not any(r['link'] for r in old)
        new = read(candidate, order)
        recovered(new)
        assert [p[:2] for p in new[1]['positions']] == [[39,11],[40,12],[41,14],[39,12],[40,13]]
        assert new[-1]['progress'] >= control[-1]['progress']
