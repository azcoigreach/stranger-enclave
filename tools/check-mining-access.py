"""Compare two blocked and two healthy stock worlds, plus the opposite role order."""
from collections import Counter
import json
from pathlib import Path
from statistics import mean
import sys


def read(path, stop=3501):
    directory = Path(path)
    rows = [json.loads(line) for line in (directory / 'samples.jsonl').read_text().splitlines()]
    assert [r['t'] for r in rows] == list(range(1, stop + 1))
    assert [r['t'] for r in rows if r['cold']] == ([1, 401] if stop > 400 else [1])
    assert not (directory / 'errors.log').exists() and not any(r['alerts'] for r in rows)
    assert all(sum(r['bySource']) == r['harvest'] and r['level'] == 3 for r in rows)
    assert sum(r['reason'].startswith('SPAWNING_') for r in rows[:-1]) == sum(len(r['spawn']) for r in rows)
    return rows


def recovered(rows):
    assert rows[0]['tile'] == 'hauler' and rows[0]['action'] == 'SWAP'
    assert rows[1]['miner'][0][1:3] == [10, 30] and rows[1]['action'] == 'ON_TILE'
    assert rows[2]['harvester'] == [rows[0]['miner'][0][4]] and rows[2]['harvest'] == 8
    assert rows[2]['action'] == 'HARVESTED' and rows[-1]['blocked'] == 1
    assert not any(r.get('tile') == 'hauler' for r in rows[1:])
    assert any(r['delivered'] for r in rows)


def summarize(rows):
    def first(test):
        return next((r['t'] for r in rows if test(r)), None)

    costs = Counter()
    for r in rows:
        for role, cost in r['spawn']:
            costs[role] += cost
    harvest = sum(r['harvest'] for r in rows)
    ticks = len(rows)-1
    count = len(rows[0]['sources'])
    cycles = []
    for i in range(count):
        energy = 0
        for prev, r in zip(rows, rows[1:]):
            energy += r['bySource'][i]
            if prev['sources'][i][1] == 1 and r['sources'][i][0] == 3000:
                cycles.append(energy)
                energy = 0
    carriers = sum(r['haulers'] for r in rows)
    completed = Counter(rows[-1]['structures']) - Counter(rows[0]['structures'])
    print(ticks, 'ticks', 'harvest', harvest, 'nominal %', round(100*harvest/(10*ticks*count), 2),
          'completed cycles', Counter(cycles), 'delivered', sum(r['delivered'] for r in rows),
          'first harvest/miner/delivery/miner purchase', first(lambda r: r['harvest']),
          first(lambda r: r.get('tile') == 'miner'), first(lambda r: r['delivered']),
          first(lambda r: any(role == 'miner' for role, _ in r['spawn'])),
          'obstruction', sum(r.get('tile') == 'hauler' if count == 1 else r['occupied'] for r in rows),
          'controller', rows[-1]['progress'], 'build', sum(r['build'] for r in rows), completed,
          'loaded/wait %', *(round(100*sum(r[k] for r in rows)/carriers, 2) for k in ['loaded', 'waiting']),
          'spend', sum(costs.values()), costs,
          'CPU mean/p95', round(mean(r['cpu'] for r in rows), 3),
          round(sorted(r['cpu'] for r in rows)[ticks*95//100], 3),
          'Memory start/end/peak', rows[0]['chars'], rows[-1]['chars'], max(r['chars'] for r in rows))


if __name__ == '__main__':
    baseline, fixed, control, healthy = map(read, sys.argv[1:5])
    recovered(read(sys.argv[5], 65))
    recovered(fixed)
    assert all(r['waiting'] == 6 and r['miner'][0][3] == 'WAIT_MINING_SLOT' and
               not r['harvest'] and r['sources'][0][0] == 3000 for r in baseline[:649])
    assert len({c for r in fixed for c in r['harvester']}) >= 3
    assert sum(r['delivered'] for r in fixed) > sum(r['delivered'] for r in baseline)
    assert not any(r['occupied'] for r in healthy)
    assert sum(r['harvest'] for r in healthy) >= sum(r['harvest'] for r in control)
    assert all(any(r['harvest'] for r in fixed[i:i+3]) for i in range(0, len(fixed)-2))
    assert all(sum(r['harvest'] for r in run[1:1501]) == 30000 for run in [control, healthy])
    assert sum(r['harvest'] for r in fixed) > sum(r['harvest'] for r in baseline)
    assert fixed[-1]['progress'] > baseline[-1]['progress'] and 'tower' in fixed[-1]['structures']
    for label, rows in zip(['dev blocked', 'fixed blocked', 'dev healthy', 'fixed healthy'],
                           [baseline, fixed, control, healthy]):
        print(label)
        summarize(rows[:1501])
        summarize(rows)
