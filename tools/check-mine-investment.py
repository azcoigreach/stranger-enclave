"""Summarize complete #111 stock-engine observations and verify cash repayment against settled receipts."""
import argparse
import json
from pathlib import Path


def summarize(directory, ticks):
    if (directory / 'errors.log').exists() and (directory / 'errors.log').stat().st_size:
        raise ValueError(f'{directory}: engine reported runtime errors')
    samples = [json.loads(line) for line in (directory / 'samples.jsonl').read_text().splitlines()]
    assert [s['t'] for s in samples] == list(range(25, ticks + 1, 25)), directory
    assert all(not s['alerts'] for s in samples), directory
    assert samples[0]['generation'] < samples[-1]['generation'], 'missing global reset'
    last = samples[-1]
    windows = [s['observation'] for s in samples if s.get('observation')]
    assert [(w['from'], w['to'], w['ticks']) for w in windows] == [
        (start, start + 1499, 1500) for start in range(1, ticks, 1500)]
    def total(key):
        return sum(w['block'][key] for w in windows)
    assert total('groundIn') == total('groundOut')
    assert total('terminalIn') == total('terminalOut')
    routes = {key for w in windows for room in w['rooms'].values()
              for key, route in room['routes'].items() if route['delivered'] > 0}
    meter = last['meter']
    bank = lambda sample: sum(r.get('bank', 0) for r in sample['rooms'])
    result = dict(version=windows[-1]['version'], ticks=ticks, local=total('localHarvest'),
                  remoteHarvest=meter.get('remoteHarvest'), remote=total('remoteDelivered'), crew=total('crewEnergy') + total('reservationEnergy'),
                  regionalNet=total('surplus'), productiveSources=len(routes), upgrades=total('upgradeEnergy'),
                  construction=total('buildEnergy'), repair=total('repairEnergy'),
                  rcl=[r['rcl'] for r in last['rooms']], built=sum(r['built'] for r in last['rooms']),
                  bankMin=meter.get('min', min(map(bank, samples))),
                  bankTrajectory=[bank(s) for s in samples if s['t'] % 1500 == 0],
                  cpu=meter['cpu'] / meter['ticks'], occupancy=meter['busy'] / meter['capacity'],
                  bucketMin=min(w['performance']['bucketMin'] for w in windows),
                  bucketEnd=last['bucket'], bytes25=samples[0]['bytes'], bytesEnd=last['bytes'],
                  ground=total('groundIn'), terminal=total('terminalIn'), fees=total('marketFees') + total('transferFees'),
                  purchased=total('purchased'), interrupted=any(s.get('mine') == 'UNSAFE_REMOTE' for s in samples))
    result['remoteNet'] = result['remote'] - result['crew']
    if ticks == 4500:
        assert len(last['rooms']) == 11
        reports=[s['policy'] for s in samples if s.get('policy')]
        assert len(reports) == ticks // 100 and all(r['memoryByteDelta'] == 0 for r in reports)
    else:
        assert result['bankMin'] >= 20000, 'RCL4 emergency floor breached'
        result.update(firstSpend=last.get('firstSpend'), firstDelivery=last.get('firstDelivery'),
                      payback=last.get('payback'), firstQuote=meter.get('firstQuote'), commissioned=meter.get('commissioned'))
        if last.get('payback'):
            assert last['firstSpend'] < last['firstDelivery'] <= last['payback']
            assert last['delivered'] >= last['spent'] > 0
            assert last['spent'] == sum(b['cost'] for b in meter['births']) == result['crew']
            result['costAtPayback'] = sum(b['cost'] for b in meter['births'] if b['tick'] <= last['payback'])
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--footprint', nargs='+', type=Path, required=True)
    parser.add_argument('--recovery', nargs='+', type=Path, required=True)
    parser.add_argument('--control', type=Path, required=True)
    args = parser.parse_args()
    rows = {str(p): summarize(p, 4500) for p in args.footprint}
    for path in args.recovery:
        case = rows[str(path)] = summarize(path, 6000)
        assert case['payback'] and case['remoteNet'] > 0 and case['interrupted'], path
        if case['firstQuote']:
            assert case['commissioned']['spent'] == case['firstQuote']['cost']
    control = rows[str(args.control)] = summarize(args.control, 6000)
    assert control['productiveSources'] == 0 and control['crew'] == 0
    for path in args.recovery:
        if rows[str(path)]['firstQuote'] and rows[str(path)]['firstQuote']['gap'] == 0:
            assert rows[str(path)]['bankTrajectory'][-1] > control['bankTrajectory'][-1]
    print(json.dumps(rows, indent=2))
