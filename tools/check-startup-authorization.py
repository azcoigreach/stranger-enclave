"""Compare v0.2.119 and its correction on the reprice and tight mine-investment fixtures."""
import argparse
import json
from pathlib import Path
from runpy import run_path


def repriced(directory):
    samples = [json.loads(line) for line in (directory / 'samples.jsonl').read_text().splitlines()]
    assert [s['t'] for s in samples] == list(range(25, 851, 25)), directory
    assert all(not s['alerts'] for s in samples), directory
    assert not (directory / 'errors.log').exists() or not (directory / 'errors.log').stat().st_size, directory
    end = samples[-1]
    assert end['generation'] > samples[0]['generation'], directory
    meter = end['meter']
    approved, revised, canceled = meter['firstQuote'], meter['repriced'], meter['reconciled']
    assert approved['decision'] == 'FUNDED' and approved['sourceId'] == revised['sourceId'], directory
    assert approved['cost'] == revised['remaining'] and revised['tick'] < canceled['tick'], directory
    return dict(revised=revised, canceled=canceled, crew=meter.get('nativeCrew', []), firstSpend=end['firstSpend'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--reprice', nargs=2, type=Path, required=True, metavar=('BASE', 'FIX'))
    parser.add_argument('--tight', nargs=2, type=Path, required=True, metavar=('BASE', 'FIX'))
    args = parser.parse_args()
    old, new = map(repriced, args.reprice)
    assert old['revised'] == new['revised'] and old['canceled']['tick'] == new['canceled']['tick']
    assert old['canceled']['spent'] == 600 and len(old['crew']) == 1 and old['crew'][0].startswith('remoteHauler-')
    assert old['firstSpend'] < old['canceled']['tick'] < new['firstSpend']
    assert new['canceled']['spent'] == 0 and new['crew'] == []

    summarize = run_path(str(Path(__file__).with_name('check-mine-investment.py')))['summarize']
    tight = [summarize(p, 6000) for p in args.tight]
    for case in tight:
        assert case['firstQuote']['gap'] > 0 and case['interrupted']
        assert case['commissioned']['spent'] == case['firstQuote']['cost']
        assert case['payback'] and case['remoteNet'] > 0
    for key in ('firstQuote', 'commissioned', 'firstSpend', 'firstDelivery', 'payback'):
        assert tight[0][key] == tight[1][key], key
    print(json.dumps(dict(reprice=[old, new], tight=tight), indent=2))
