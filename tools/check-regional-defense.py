"""Summarize resolved W8N6 combat, economic totals and timing from the private fixture."""
import json
import math
import statistics
import sys
from pathlib import Path


def measure(path):
    rows = [json.loads(line) for line in (path/'samples.jsonl').read_text().splitlines()]
    assert [r['t'] for r in rows] == list(range(1, 1501)), path
    assert all(r['rooms'] == 13 and not r['alerts'] for r in rows), path
    assert [r['t'] for r in rows if r['cold']] == [1, 31], path
    assert not (path/'errors.log').exists(), path

    def first(predicate):
        return next((r['t'] for r in rows if predicate(r)), None)

    cpu = sorted(r['cpu'] for r in rows)
    initial = dict(rows[0]['assets'])
    towers = dict(rows[0]['towers'])
    active = [r for r in rows if r['foes']]
    damage = [a for r in rows for a in r['damage']]
    dead = [(r['t'], i, kind) for r in rows for i, kind in r['deaths']]
    # The scripted enemy attacks only assets and defenders. Exclude ordinary
    # attrition and enemy deaths from the casualty metric.
    # Identify the raider by its first hit on an initial structure.
    raiders = {attacker for attacker, target, _ in damage if target in initial}
    crew = {target for attacker, target, _ in damage if attacker in raiders and target not in initial}
    arrivals = {name: first(lambda r: any(c[0] == name and c[1] == 'W8N6'
                                         for c in r['defenders']))
                for name in rows[-1].get('roster', [])}
    return dict(
        cpu=[round(x, 2) for x in (statistics.mean(cpu), cpu[math.ceil(.95*len(cpu))-1], max(cpu))],
        over150=sum(x > 150 for x in cpu),
        bucket=[rows[0]['bucket'], min(r['bucket'] for r in rows), rows[-1]['bucket']],
        memory=[rows[-1]['chars'], max(r['chars'] for r in rows)],
        harvest=sum(r['harvest'] for r in rows), delivered=sum(r['delivered'] for r in rows),
        progress=rows[-1]['progress']-rows[0]['progress'],
        firstDecision=first(lambda r: bool(r.get('reason'))),
        firstRequest=first(lambda r: r.get('request') or r.get('roster')),
        arrival=arrivals, spawnEnergy=max(r.get('spent', 0) for r in rows),
        firstFire=first(lambda r: any(a in towers for a, _, _ in r['damage'])),
        firstNetDamage=first(lambda r: any(h < dict(rows[0]['foes'])[n] for n, h in r['foes'])),
        firstDelivery=first(lambda r: r['fuel']),
        firstReady=first(lambda r: len(r['towers']) == 2 and all(e >= 10 for _, e in r['towers'])),
        towerEnergy=10*sum(a in towers for a, _, _ in damage),
        dryTowerTicks=sum(e < 10 for r in active for _, e in r['towers']),
        allDry=sum(bool(r['towers']) and all(e < 10 for _, e in r['towers']) for r in active),
        removed={n:first(lambda r: n not in dict(r['foes'])) for n, _ in rows[0]['foes']},
        damage=sum(amount for _, target, amount in damage if target in initial),
        destroyed=[(tick, kind) for tick, i, kind in dead if i in initial],
        defenderLosses=max(r.get('loss', 0) for r in rows),
        damagedCreepDeaths=[(tick, i) for tick, i, kind in dead if i in crew and kind == 'creep'],
    )


if __name__ == '__main__':
    for arg in sys.argv[1:]:
        print(Path(arg).name, json.dumps(measure(Path(arg))))
