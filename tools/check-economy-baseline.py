"""Compare independent launcher runs and reconcile report windows to engine observations."""
import argparse
import json
import math
from statistics import mean, median
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('baseline', type=Path, help='Baseline samples.jsonl')
parser.add_argument('--shadow-policy', action='store_true', help='Verify the policy reports against v0.2.117')
parser.add_argument('candidate', type=Path, help='Reporting build samples.jsonl')
args = parser.parse_args()


def load(path):
    samples = [json.loads(line) for line in path.read_text().splitlines()]
    assert [s['t'] for s in samples] == list(range(25, 4501, 25))
    assert not any(s['alerts'] for s in samples)
    assert samples[-1]['generation'] > samples[0]['generation']
    paused = next(s for s in samples if s['t'] > 900 and s.get('mine') in ('UNSAFE_REMOTE', 'STALE_INTEL'))
    assert any(s.get('incident') == 'FRESH_SAFE_ROUTE' and s.get('delivered', 0) > paused['delivered']
               for s in samples if s['t'] > paused['t'])
    return samples


base, candidate = map(load, [args.baseline, args.candidate])
layout = lambda run: [(r['name'], r['rcl']) for r in run[0]['rooms']]
assert base[0]['version'] == ('0.2.117' if args.shadow_policy else '0.2.107')
assert layout(base) == layout(candidate)
print('Starting rooms and RCL', layout(base))
for label, run in [('baseline', base), ('candidate', candidate)]:
    row = run[-1]
    meter = row['meter']
    assert meter['ticks'] == 4500
    print(label, row['version'], 'ticks 1–4500; mean/peak CPU',
          round(meter['cpu']/meter['ticks'], 2), round(meter['peak'], 2),
          'busy spawn fraction', round(meter['busy']/meter['capacity'], 4),
          'seed mine delivered / new body costs', row.get('delivered'), row.get('spent'))

prior_delivered = prior_busy = prior_capacity = 0
for t in (1500, 3000, 4500):
    s = candidate[t//25-1]
    report, meter = s['observation'], s['meter']
    block, perf = report['block'], report['performance']
    rooms = report['rooms']
    assert (report['from'], report['to'], report['ticks']) == (t-1499,t,1500)
    assert len(rooms) == len(s['rooms'])
    assert all(rooms[r['name']]['level'] == r['rcl'] for r in s['rooms'])
    groups = [perf['ordinary'], perf['regional']]
    assert all(g['ticks'] > 0 and g['peakCpu'] >= g['averageCpu'] for g in groups)
    assert sum(g['ticks'] for g in groups) == 1500
    assert sum(g['busySpawnTicks'] for g in groups) == meter['busy'] - prior_busy
    assert sum(g['availableSpawnTicks'] for g in groups) == meter['capacity'] - prior_capacity
    prior_busy, prior_capacity = meter['busy'], meter['capacity']
    assert block['terminalIn'] == block['terminalOut'] and block['groundIn'] == block['groundOut']
    assert block['localHarvest'] == sum(sum(r['localSources'].values()) for r in rooms.values())
    assert block['production'] == block['localHarvest'] + block['remoteDelivered']
    if t > 1500:
        prior = {r['name']:r for r in candidate[(t-1500)//25-1]['rooms']}
        for r in s['rooms']:
            before = prior[r['name']].get('bank')
            if before is not None and r.get('bank') is not None:
                assert rooms[r['name']]['storageDelta'] == r['bank'] - before
    assert block['spending'] >= block['spawnEnergy'] >= block['crewEnergy'] + block['reservationEnergy']
    assert block['surplus'] == block['production'] - block['spending']  # closed fixture, no market counterparty
    assert block['remoteDelivered'] == sum(r['delivered'] for room in rooms.values() for r in room['routes'].values())
    target = 'W7N7' if len(rooms) == 11 else 'W7N5'
    seeded = [r for r in rooms['W7N6']['routes'].values() if r['room'] == target]
    assert sum(r['delivered'] for r in seeded) == s.get('delivered',0) - prior_delivered
    prior_delivered = s.get('delivered',0)
    for room in rooms.values():
        for r in room['routes'].values():
            if r['delivered'] == 0:
                assert r['spawnTicksPer1000'] is None and r['crewCpuPer1000'] is None
    print(t, 'production / surplus / storage delta', block['production'], block['surplus'], block['storageDelta'],
          'active / productive routes', block['activeRoutes'], block['productiveRoutes'],
          'ordinary / regional mean CPU', *(round(g['averageCpu'],2) for g in groups),
          'observation bytes', s['observationBytes'])

if args.shadow_policy:
    readings = [s for s in candidate if s['t'] % 100 == 0]
    assert len(readings) == 45
    for s in readings:
        policy = s['policy']
        region, reports = policy['region'], policy['reports']
        assert policy['memoryByteDelta'] == 0
        assert len(reports) == region['measuredRooms'] == region['rooms'] == len(s['rooms'])
        assert all(r['mode'] == 'shadow' and r['operationalTarget'] <= 4 for r in reports)
        assert math.isclose(region['actualProduction'], sum(r['observedIncome'] for r in reports))
        for r in reports:
            net = r['actualLocalProduction'] + r['observedRemoteNet']
            assert math.isclose(r['availableIncome'], net - r['operatingExpenses'] - r['committedExports'], abs_tol=1e-9)
            assert math.isclose(r['incomeShortfall'], max(0, r['desiredIncome'] - net), abs_tol=1e-9)
            if 'interior' in r['roles']:
                assert r['desiredRemoteSources'] == 0
            if r['recommendedAction'] == 'REQUEST_IMPORT':
                assert r['importSupplier'] and r['importSupplier'] != r['name']
            if 'importAmount' in r:  # Added during #118 review. Older retained reports lack this field.
                assert (r['importAmount'] > 0) == (r['recommendedAction'] == 'REQUEST_IMPORT')
                if r['recommendedAction'] == 'WAIT_FOR_IMPORT':
                    assert r['importSupplier'] and r['importAmount'] == 0
                    assert r['limitingConstraint'] in ('DELIVERY_THRESHOLD','RELIEF_ASSIGNED','TERMINAL_PENDING')
        if s['t'] % 1500 == 0:
            windows = [s['observation']]
            if s['t'] > 1500:
                windows.append(candidate[(s['t']-1500)//25-1]['observation'])
            for r in reports:
                history = [w['rooms'][r['name']] for w in windows]
                ticks = sum(w['ticks'] for w in history)
                assert ticks == r['observationTicks']
                assert math.isclose(r['actualLocalProduction'], sum(w['localHarvest'] for w in history)/ticks)
                assert math.isclose(r['actualRemoteProduction'], sum(w['remoteDelivered'] for w in history)/ticks)
                assert math.isclose(r['operatingExpenses'], sum(w['spending']-w['crewEnergy']-w['reservationEnergy'] for w in history)/ticks)
    for field in ['regionalCpu','roomsCpu']:
        costs = [s['policy'][field] for s in readings]
        print(field, 'calls / mean / median / peak', len(costs), *(round(v,3) for v in (mean(costs), median(costs), max(costs))))
    print('Persistent Memory byte difference across all policy queries: 0')
