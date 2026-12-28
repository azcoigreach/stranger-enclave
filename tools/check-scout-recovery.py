"""Check resolved native observations in the regional scout recovery fixtures."""
import argparse
import json
from pathlib import Path


def read(path):
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    assert rows and [r['t'] for r in rows] == list(range(1, rows[-1]['t'] + 1))
    return rows


def interrupted(rows):
    last = None
    fresh = 0
    visits = []
    for r in rows:
        if 'W7N5' in r['seen']:
            last = r['t']
            visits.append(last)
        if last is not None and r['t'] - last <= 500:
            fresh += 1
    return dict(first=visits[0] if visits else None,
                longestGap=max((b-a for a,b in zip(visits, visits[1:])), default=None),
                freshTicks=fresh, ticks=len(rows), compliance=100*fresh/len(rows))


def measure(mode, rows):
    expected = {'split':3300, 'stranded':1800, 'campaign-only':800, 'campaign-capacity':80, 'corner-recovery':120, 'campaign-danger':1450, 'interrupted':1800}
    assert len(rows) == expected[mode], ('incomplete run', mode, len(rows))
    births = [(r['t'], name) for r in rows for name in r['born']]
    for r in rows:
        targets = [c[4] for c in r['scouts'] if c[4]]
        assert len(targets) == len(set(targets)), ('duplicate assignment',r['t'])
    if mode == 'corner-recovery':
        assert all(not r['edges'] and set(r['privateEdges'])=={'W7N6/W7N5'} and r['loops']==1 for r in rows)
        rooms=[(r['t'],c[1]) for r in rows for c in r['scouts'] if c[0]=='survey']
        assert all(room!='W7N5' for _,room in rooms)
        arrival=next(t for t,room in rooms if room=='W8N6')
        return dict(blocked='W7N6/W7N5',alternative='W8N6',arrival=arrival,loops=1)
    if mode == 'campaign-capacity':
        initial=rows[0]
        homes={c[1] for c in initial['scouts'] if c[0].startswith('routine-')}
        missing=set(initial['staffing']['routine'])-homes
        assert len(homes)==3 and len(missing)==1 and initial['staffing']['probe']=='survey'
        assert len(births)==1, ('expected one routine purchase', births)
        tick,name=births[0]
        assert rows[tick-1]['staffing']['probe']=='survey' and name.startswith('survey-'+missing.pop()+'-')
        assert any(c[0]==name and c[6] is not None for r in rows for c in r['scouts'])
        assert max(len(r['scouts']) for r in rows)==5
        return dict(purchase=name,tick=tick,probe='survey',peakPopulation=5)
    if mode == 'interrupted':
        result = interrupted(rows)
        assert result['first'] and result['longestGap'] <= 500
        assert result['freshTicks'] == len(rows)-result['first']+1
        return result
    if mode == 'split':
        safe = {'W7N6','W7N5','W9N8','W9N7','W4N4','W4N3','W4N2','W3N2'}
        seen = set()
        sweeps = []
        for r in rows:
            seen.update(r['seen'])
            if safe <= seen:
                sweeps.append(r['t'])
                seen.clear()
        assert len(sweeps) >= 2 and max(len(r['scouts']) for r in rows) <= 6
        return dict(safeRooms=len(safe), sweeps=sweeps, purchases=len(births))
    if mode == 'stranded':
        survivors = [(r['t'], c[1]) for r in rows for c in r['scouts'] if c[0]=='survey']
        discount = next(r['stranded'] for r in rows if r.get('stranded') is not None)
        relief = [t for t,name in births if 10<t<250 and name.startswith('survey-W4N6-')]
        assert len(relief)==1 and 50<=relief[0]-discount<=75
        assert all('W7N6' not in r['owned'] for r in rows[11:])
        assert all(room!='W6N6' for t,room in survivors if 10<=t<1500)
        arrival = next(t for t,room in survivors if room=='W4N6')
        assert 250<arrival<1000
        return dict(sponsorLost=11,isolatedSince=discount,replacement=relief[0],alternateOpened=250,
                    survivorReachedSponsor=arrival,purchases=births)
    visits = [(r['t'], r.get('strikes',0), r.get('unsafeUntil',0)) for r in rows if 'W7N7' in r['seen']]
    assert len(births)==1 and len({c[0] for r in rows for c in r['scouts']})==1
    assert len(visits)>=3
    if mode=='campaign-danger':
        assert [v[1] for v in visits[:4]]==[1,2,3,0]
        for i,minimum in enumerate([125,250,500]):
            assert visits[i+1][0]-visits[i][0]>=minimum
        assert 700<visits[3][0]<visits[3][2]
    else:
        assert all(b[0]-a[0]>=250 for a,b in zip(visits,visits[1:]))
    return dict(purchases=births,objectiveVisits=visits)


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['interrupted','split','campaign-only','campaign-capacity','corner-recovery','campaign-danger','stranded'])
    parser.add_argument('samples',type=Path)
    args=parser.parse_args()
    print(json.dumps(measure(args.mode,read(args.samples)),indent=2))
