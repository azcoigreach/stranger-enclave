"""Check native survey telemetry against the seed graph, never inferred room visits."""
import argparse
import json
import statistics
from pathlib import Path


def check(root, ticks, require_full):
    database = json.loads((root / 'db.json').read_text())
    rooms = next(c['data'] for c in database['collections'] if c['name'] == 'rooms')
    interior = {r['_id'] for r in rooms if not r['bus']}
    perimeter = {r['_id'] for r in rooms if r['bus']}
    assert len(interior) == 81 and len(perimeter) == 40
    rows = [json.loads(line[4:]) for line in (root / 'log').read_text().splitlines()
            if line.startswith('OBS ')]
    times = [int(line)/1000 for line in (root / 'perf').read_text().splitlines() if line.isdecimal()]
    assert len(rows) == len(times) == ticks
    assert [r["t"] for r in rows if r["cold"]] == [t for t in (1,31,2100) if t<=ticks]
    previous, last, first, snapshots = {}, {}, None, []
    losses = delivered = peak = revisits = 0
    sponsors = set(rows[0]['seen'])
    assert len(sponsors) == 20
    for t, row in enumerate(rows, 1):
        assert row['t'] == t and row['homes'] == 20 and not row['loops']
        seen = set(row['seen'])
        assert sponsors <= seen <= interior | perimeter
        actual = {s[1] for s in row['scouts']}
        assert seen == sponsors | actual
        for n in seen:
            if n in last and last[n] + 1 < t:
                revisits += 1
            last[n] = t
        if first is None and len(last) == 121:
            first = t
        targets = [s[2] for s in row['scouts'] if s[2]]
        assert len(targets) == len(set(targets))
        assert set(targets) <= interior | perimeter
        current = {s[0]: s[3] for s in row['scouts']}
        losses += sum((ttl or 0) > 1 for n, ttl in previous.items() if n not in current)
        previous = current
        delivered += row['delivered']
        peak = max(peak, row['bytes'])
        if t % 1500 == 0:
            snapshots.append(dict(tick=t, interior=len(interior & last.keys()),
                                  ring=len(perimeter & last.keys()), revisits=revisits,
                                  lost=losses, delivered=delivered, peak=peak,
                                  host_ms=round(statistics.mean(times[:t]), 3)))
    if require_full:
        assert first and not losses and revisits and delivered and peak < 100000
    return dict(first_full=first, missing=sorted((interior | perimeter) - last.keys()), windows=snapshots)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('--ticks', type=int, default=4500)
    parser.add_argument('--require-full', action='store_true')
    args = parser.parse_args()
    print(json.dumps(check(args.root, args.ticks, args.require_full)))
