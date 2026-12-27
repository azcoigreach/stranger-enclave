"""Verify settled stock-engine outcomes for the PR #119 economic audit."""
import argparse
import json
from pathlib import Path


def read_result(world):
    errors = world / 'errors.log'
    assert not errors.exists() or not errors.stat().st_size, world
    rows = [json.loads(line) for line in (world / 'samples.jsonl').read_text().splitlines()]
    assert [row['t'] for row in rows] == list(range(1, 26)), world
    assert rows[-1]['generation'] > rows[0]['generation'], 'global reset missing'
    result = rows[-1]['result']
    assert result['site'] == result['transfer'] == result['destruction'] == 0
    assert result['nativeBirth'].startswith('remoteHauler-')
    assert result['purchase'] == 600 and result['remaining'] == 2050
    assert result['refilled'] == 200 and result['lost'] and result['recovered'] == 3200
    return result


def shipment_result(world):
    rows = [json.loads(line) for line in (world / 'samples.jsonl').read_text().splitlines()]
    assert [row['t'] for row in rows] == list(range(1, 46)), world
    assert rows[-1]['generation'] > rows[0]['generation'], world
    errors = world / 'errors.log'
    assert not errors.exists() or not errors.stat().st_size, world
    return rows[-1]['result']


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('control', type=Path)
    parser.add_argument('candidate', type=Path)
    parser.add_argument('--intent-log', type=Path, help='Funding audit of the 26 saved PR #120 inputs')
    parser.add_argument('--shipments', nargs=2, type=Path, metavar=('CONTROL','CANDIDATE'),
                        help='45-tick funded-terminal worlds')
    parser.add_argument('--partial-shipments', nargs=2, type=Path, metavar=('PRIOR','CANDIDATE'),
                        help='45-tick courier-loss worlds before and after the partial dispatch fix')
    args = parser.parse_args()
    if args.partial_shipments:
        prior, fixed = map(shipment_result, args.partial_shipments)
        for result in (prior, fixed):
            assert result['crewCash'] == 2650 and result['storage'] == 100050
        assert prior['arrived'] == 0 and prior['terminal'] == 850
        assert fixed['sends'] == 1 and fixed['arrived'] == fixed['payload'] == 823
        assert fixed['fee'] == 27 and fixed['terminal'] == 0
    if args.shipments:
        for index, world in enumerate(args.shipments):
            result = shipment_result(world)
            assert result['funded'] == 900 and result['crewCash'] == 2650
            if index == 0:
                assert result['arrived'] == 0 and result['storage'] == 100900
            else:
                assert result['sends'] == 1 and result['arrived'] == result['payload'] == 871
                assert result['fee'] == 29 and result['storage'] == 100000 and result['terminal'] == 0
    if args.intent_log:
        rows = [json.loads(line) for line in args.intent_log.read_text().splitlines()]
        for cpu in (10, 220):
            changes = [r for r in rows if r['cpu'] == cpu and 'action' in r]
            # On tick 588 the legacy 433-energy job has already delivered 300.
            # At low CPU both builds collect the exact remainder. The reviewed
            # control fails to issue that pickup at the high CPU reading.
            if cpu == 10:
                assert changes == []
            else:
                action, = changes
                assert (action['tick'], action['action']) == (588, 'withdraw')
                assert action['id'] == '00000000000000000000004e' and 'before' not in action
                assert action['after'] == {'id':'000000000000000000000003','resourceType':'energy','amount':133}
            stats, = [r for r in rows if r['cpu'] == cpu and 'inputs' in r]
            assert (stats['inputs'], stats['spawnIntents'], stats['sourceComparisons']) == (26, 17, 286)

    old, new = map(read_result, (args.control, args.candidate))
    for key, pair in {'forward': (-800, 1200), 'reserved': (500, 1), 'withdrawn': (500, 1),
                      'built': (0, 25), 'deferred': (0, 5000), 'courier': (0, 100)}.items():
        assert (old[key], new[key]) == pair, key
    assert old['engineer'] == 0 < new['engineer']
    assert old['after'] - old['before'] == old['purchase']
    assert new['after'] == new['before'] == new['delayFree']
    assert old['afterRefill'] == old['delayFree']
    assert new['afterRefill'] - new['delayFree'] == new['refilled']
    print(json.dumps({'control': old, 'candidate': new}, indent=2))
