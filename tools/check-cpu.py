"""Compare unmodified stock-engine CPU logs. Only behavioral checks are gates."""
import argparse
from collections import Counter
import json
from math import ceil
from pathlib import Path
from statistics import mean, median


def timing(rows):
    values = sorted(r['cpu'] for r in rows)
    rooms = rows[0]['rooms']
    target = min(rows[0]['limit'], 20 + 10 * rooms)
    return dict(ticks=len(values), rooms=rooms, target=target, median=round(median(values), 2),
                perRoom=round(mean(values)/rooms, 2), mean=round(mean(values), 2),
                p95=round(values[ceil(.95 * len(values)) - 1], 2),
                peak=round(values[-1], 2), above=sum(v > target for v in values))


def verify_defense(rows, regional):
    """The fixture injects the first raid after tick 900 and the siege after 1000."""
    assert rows[901].get('hit', 0) > 0, 'no attack event after the first raid'
    if not regional:
        assert any(r.get('siege') == 'NO_AFFORDABLE_COUNTER' for r in rows[1000:1220]), (
            'missing legacy siege response')
        return

    # Regional defense (#152) replaced the old generic hold in owned rooms.
    assert rows[1000].get('siege') == 'PROTECT_ASSETS', 'no asset protection on contact'
    assert rows[1001].get('hit', 0) > 0, 'no attack event following siege contact'
    verifying = next((r['t'] for r in rows[1001:1220] if r.get('siege') == 'VERIFYING_CLEARANCE'), None)
    assert verifying is not None, 'missing clearance verification'
    assert any(r.get('siege') == 'FRESH_SAFE_ROUTE' for r in rows[verifying:]), (
        'no confirmed safe route after clearance verification')


def movement_cost(rows):
    """Sum CPU over observed transitions, including calls where no one moved."""
    moves = [row['movement'] for row in rows if 'movement' in row]
    if not moves:
        return None
    for row in rows:
        if row.get('cold') or row['t'] == 1:
            assert 'movement' not in row, 'no prior movement survives a reset'
            continue
        m = row.get('movement')
        assert m and m['tick'] == row['t'] - 1, 'missing or misaligned movement'
        assert 0 <= m['resolved'] <= m['requested'] and m['cpu'] >= 0
    cpu = sum(m['cpu'] for m in moves)
    resolved = sum(m['resolved'] for m in moves)
    return dict(transitions=len(moves), requested=sum(m['requested'] for m in moves),
                resolved=resolved, cpu=round(cpu, 3),
                cpuPerMovedCreep=round(cpu/resolved, 5) if resolved else None)


def analyze(path, paired):
    rows = [json.loads(s) for s in (path / 'samples.jsonl').read_text().splitlines()]
    assert rows and all(r['t'] == i for i, r in enumerate(rows, 1)), 'missing or duplicate ticks'
    assert not (path / 'errors.log').exists() and not any(r['alerts'] for r in rows)
    scale = rows[0]['rooms']
    assert scale in (12, 13, 15, 20, 24)
    assert all(r['rooms'] == scale and r['limit'] == 260 for r in rows)
    last = rows[-1]
    bucket = [r['bucket'] for r in rows]
    # The cap hides unused CPU. Only unsaturated transitions identify the charge.
    residuals = [a['limit'] + a['bucket'] - b['bucket'] - a['cpu']
                 for a, b in zip(rows, rows[1:]) if 0 < b['bucket'] < 10000]
    stats = dict(all=timing(rows), bucket=[bucket[0], min(bucket), bucket[-1]],
                 uncapped=len(residuals), residual=round(mean(residuals), 2) if residuals else None,
                 chars=last['chars'], maxChars=max(r['chars'] for r in rows))
    heaps = [r['heap'] for r in rows if r.get('heap')]
    if heaps:
        stats.update(meanHeap=round(mean(heaps)), maxHeap=max(heaps))
    if 'imports' in last:
        stats['imports'] = last['imports']
    if 'jobs' in last:
        # Count calls and simultaneous room work after the mandatory cold setup.
        jobs = [Counter(j.split(':')[0] for j in r['jobs']) for r in rows if not r['cold']]
        stats['schedule'] = {k: dict(calls=sum(j[k] for j in jobs), peak=max(j[k] for j in jobs),
                                     ticks=sum(bool(j[k]) for j in jobs)) for k in sorted(set().union(*jobs))}
    for label in ['cold', 'periodic', 'ordinary']:
        group = [r for r in rows if label == ('cold' if r['cold'] else
                 'periodic' if r['rank'] or r['t'] % 100 == 0 else 'ordinary')]
        if group:
            stats[label] = timing(group)
    for key in ['harvest', 'build', 'delivered', 'downtime', 'hit']:
        stats[key] = sum(r[key] for r in rows)
    for key in ['creeps', 'progress', 'remote', 'sequence', 'seen', 'age', 'cross', 'decision']:
        stats[key] = last.get(key)
    stats['firstHarvest'] = next((r['t'] for r in rows if r['blocked']), None)
    stats['firstHighwayObjective'] = next((r['t'] for r in rows if r.get('cross')), None)
    if 'medianAge' in last:
        stats.update(medianAge=last['medianAge'], refreshed=last['refreshed'])
    births = Counter(role for r in rows for role in r.get('born', []))
    if births:
        stats['completed'] = dict(births)
    stats['highwayEntries'] = sum(len(set(b['highway']) - set(a['highway'])) for a, b in zip(rows, rows[1:]))
    stats['deferredTicks'] = sum(bool(r.get('deferred')) for r in rows)
    # Optional overlays can remain suppressed indefinitely. Keep their wait
    # visible without including it in the noncosmetic service guarantee.
    for visual, key in [(False, 'oldestWait'), (True, 'oldestVisualWait')]:
        stats[key] = max((r['t'] - v['since'] + 1 for r in rows
                          for job, v in r.get('deferred', {}).items()
                          if job.startswith('visual:') == visual), default=0)
    stats['siege'] = dict(Counter(r['siege'] for r in rows if 'siege' in r))
    for key in ['counts', 'times', 'poll']:
        group = [r[key] for r in rows if r.get(key)]
        if group:
            stats[key] = {k: round(mean(g.get(k, 0) for g in group), 3)
                          for k in sorted(set().union(*group))}
    movement = movement_cost(rows)
    if movement is not None:
        stats['movement'] = movement
    if 'profile' in last:
        p = last['profile']
        parts = sum(sum(g.values()) for g in [p['shared'], *p['rooms'].values()])
        assert abs(p['total'] - parts - p['overhead'] - p['unattributed']) < .001
        stats['profile'] = {k: round(p[k] / p['ticks'], 3) for k in ['total', 'overhead', 'unattributed']}
        stats['profile']['shared'] = round(sum(p['shared'].values())/p['ticks'], 3)
        stats['sections'] = {k: round(sum(g.get(k, 0) for g in [p['shared'], *p['rooms'].values()])/p['ticks'], 3)
                             for k in sorted(set().union(p['shared'], *p['rooms'].values()))}
    if paired:
        assert len(rows) >= 1500 and [r['t'] for r in rows if r['cold']] == [1, 601]
        assert scale in (12, 13)
        if scale == 13:
            assert stats['imports'] > 0
        assert rows[0]['creeps'] == (216 if scale == 12 else 231) and rows[0]['seen'] == 85 and bucket[0] == 9000
        assert stats['highwayEntries'] and stats['cross'] and stats['firstHarvest'] <= 10
        assert stats['remote'] and stats['delivered'] and stats['build'] and stats['progress']
        # A stock save near the end independently confirms local replacements.
        tables = {c['name']: c['data'] for c in json.loads((path / 'db.json').read_text())['collections']}
        stats['saveTick'] = tables['env'][0]['data']['gameTime']
        assert stats['saveTick'] >= 1300
        replacements = Counter(o['name'].split('-')[0] for o in tables['rooms.objects']
                               if o['type'] == 'creep' and '-' in o['name'] and not o['spawning']
                               and o.get('ageTime', 0) >= 1500 and o['ageTime'] - 1500 <= 1300)
        stats['localBy1300'] = {role: replacements[role] for role in ['miner', 'hauler', 'worker']}
        assert all(stats['localBy1300'].values())
        assert stats['sequence'] > 100
        modules = next(c['modules'] for c in tables['users.code'] if 'bot' in c['modules'])
        stats['regionalDefense'] = 'defense$DOT$regional' in modules or 'defense.regional' in modules
        verify_defense(rows, stats['regionalDefense'])
        assert stats['oldestWait'] <= 25 + 3 * scale + 1
    return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('world', type=Path, nargs='+')
    parser.add_argument('--paired', action='store_true', help='require full 1500-tick exercise in both worlds')
    args = parser.parse_args()
    if args.paired and len(args.world) != 2:
        parser.error('supply baseline and candidate directories')
    reports = [analyze(directory, args.paired) for directory in args.world]
    if args.paired:
        for key in ('ticks', 'rooms', 'target'):
            assert reports[0]['all'][key] == reports[1]['all'][key]
    for directory, report in zip(args.world, reports):
        print(directory.name, json.dumps(report))


if __name__ == '__main__':
    main()
