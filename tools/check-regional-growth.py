"""Check resolved economic outcomes in a disposable regional or market scenario."""
import argparse
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('variant', choices=['regional', 'buffer', 'bid', 'purchase', 'sale'])
parser.add_argument('samples', type=Path)
args = parser.parse_args()
samples = [json.loads(line) for line in args.samples.read_text().splitlines()]
last = samples[-1]
assert last['generation'] >= 2 and not any(s['alerts'] for s in samples)
if args.variant == 'regional':
    assert last['t'] >= 8500
    first = samples[0]
    cycles = [next(s for s in samples if s['t'] == t) for t in (1500, 3000, 4500)]
    # The producer and collector were seeded. Include their initial 750+800 cost.
    net = cycles[-1]['delivered'] - cycles[-1]['spent'] - 1550
    assert net > 0
    interrupted = next(s for s in samples if s.get('mine') == 'STALE_INTEL' and s['t'] > 900)
    assert any(s.get('incident') == 'FRESH_SAFE_ROUTE' and
               s.get('delivered', 0) > interrupted['delivered'] for s in samples if s['t'] < 4600)
    assert any(s.get('site', 0) > 0 for s in samples)
    first_spawn = next(s for s in samples if s.get('firstSpawn'))
    assert first_spawn['t'] > 4600 and last['claimed']
    for i, room in enumerate(last['rooms']):
        assert (room['rcl'], room['progress']) > (first['rooms'][i]['rcl'], first['rooms'][i]['progress'])
        assert room['built'] > first['rooms'][i]['built']
    donor, interior, edge = last['rooms']
    assert donor['flows']['energyOut'] > 0 and interior['flows']['energyIn'] > 0
    assert edge['flows']['groundIn'] > 0 and interior['flows']['groundOut'] == edge['flows']['groundIn']
    assert all(s['rooms'][0]['bank'] >= s['rooms'][0]['floor'] for s in samples)
    assert interior['bank'] >= interior['floor']
    assert any(s['rooms'][1]['reason'] == 'IMPORT_FROM_FRONTIER' for s in samples)
    print('Gross, crew costs, net across 4,500 ticks:', cycles[-1]['delivered'], cycles[-1]['spent'] + 1550, net)
    print('First spawn observed at', first_spawn['t'])
    print('Minimum sampled storage:', [min(s['rooms'][i]['bank'] for s in samples) for i in (0,1)])
    print('Settlement and development:', [(r['name'], r['flows'], r['built'], r['rcl'], r['progress']) for r in last['rooms']])
elif args.variant == 'buffer':
    assert any(s['site'] for s in samples)
    assert last['unloaded'] > 1000 and last['progress'] > samples[0]['progress']
    assert any(s.get('buffer', 0) > 0 for s in samples)
    print('Controller buffer imports:', last['unloaded'], 'controller progress:', last['progress'])
else:
    flows = last['flows']
    initial = samples[0]['credits']
    if args.variant == 'sale':
        sold = sum(n for resource,n,price in last['tx'] if resource == 'H')
        assert sold == 1800 and last['bank'].get('H',0) + last['terminal'].get('H',0) == 3000
        assert flows['creditsEarned'] == 360000 and last['credits'] == initial + 360000
        if last.get('observation'):
            observed = last['observation']
            assert observed['saleCredits'] == flows['creditsEarned'] and observed['sold'] == 0
            assert observed['marketFees'] == flows['marketFees']
    elif args.variant == 'bid':
        assert flows['energyIn'] == 5000 and flows['marketFees'] == 0
        assert flows['creditsSpent'] == 575000 and flows['listingFees'] == 28750
        assert last['credits'] == initial - 603750 and last['outstanding'] == 0
    else:
        assert any(s.get('market',{}).get('reason') == 'STAGE_DEAL_FEE' for s in samples)
        assert flows['energyIn'] > flows['marketFees'] > 0
        if last.get('observation'):
            observed = last['observation']
            assert observed['purchased'] == flows['energyIn']
            assert observed['marketFees'] == flows['marketFees']
            assert observed['purchaseCredits'] == flows['creditsSpent']
            assert observed['terminalIn'] == 0 and observed['production'] == observed['localHarvest']
        assert flows['creditsSpent'] == sum(n*price for resource,n,price in last['tx'] if resource == 'energy')
        assert last['credits'] == initial - flows['creditsSpent']
        assert flows['creditsSpent'] / (flows['energyIn'] - flows['marketFees']) <= 120.75
    print(args.variant, flows, 'final credits', last['credits'])
