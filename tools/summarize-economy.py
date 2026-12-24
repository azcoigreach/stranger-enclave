"""Report exact covered economic flows and unresolved boundaries for an inclusive tick range."""
import argparse
from collections import Counter, defaultdict
import gzip
import json
from pathlib import Path
import sqlite3


def unpack(blob):
    return json.loads(gzip.decompress(blob)) if blob else None


def counters(window):
    rooms = {}
    for name,row in window['rooms'].items():
        values = Counter(row['flows'])
        values.update(roomTicks=row['ticks'], storageDelta=row['storageDelta'])
        for source,route in row['routes'].items():
            for k in ('delivered','crewEnergy','reservationEnergy','spawnTicks'):
                values['route/'+source+'/'+k] = route[k]
                values[k] += route[k]
        rooms[name] = values
    perf = Counter()
    for kind in ('ordinary','regional'):
        perf.update({k:window[kind][k] for k in ('cpu','ticks','busy','spawnCapacity','overLimit','bucketChange','bucketIntervals')})
    return rooms,perf


def difference(total, end, before):
    total.update(end)
    total.subtract(before)


def economics(t):
    out = dict(t)
    prod = t['localHarvest']+t['delivered']
    spending = sum(t[k] for k in ('spawnEnergy','upgradeEnergy','buildEnergy','repairEnergy','towerEnergy','linkLoss','transferFees','marketFees'))
    out.update(production=prod,operatingSpending=spending,remoteNet=t['delivered']-t['crewEnergy']-t['reservationEnergy'],
               surplus=prod-spending+sum(t[k] for k in ('terminalIn','groundIn','externalIn','purchased'))-
               sum(t[k] for k in ('terminalOut','groundOut','externalOut','sold')))
    return out


def report(db,start,end):
    """A zero checkpoint exists at start-of-window minus one, including reset windows."""
    grouped = defaultdict(dict)
    for version,begin,stop,blob in db.execute('SELECT version,start,end,data FROM windows WHERE end>=? AND start<=? ORDER BY start,end',(start-1,end)):
        grouped[version,begin][stop] = blob
    totals,performance,covered = defaultdict(Counter), Counter(), []
    for (_,begin),points in sorted(grouped.items(), key=lambda item:item[0][1]):
        lo = max(start-1,begin-1,covered[-1][1] if covered else start-1)
        cuts = sorted(k for k in points if lo<=k<=end)
        if begin-1>=lo:
            cuts.insert(0,begin-1)
        if len(cuts)<2:
            continue
        first,last=cuts[0],cuts[-1]
        left,oldperf = counters(unpack(points[first])) if first in points else ({},Counter())
        right,newperf = counters(unpack(points[last]))
        for name,values in right.items():
            difference(totals[name],values,left.get(name,{}))
        difference(performance,newperf,oldperf)
        covered.append((first+1,last))
    gaps=[]
    cursor=start
    for first,last in covered:
        if cursor<first:
            gaps.append([cursor,first-1])
        cursor=last+1
    if cursor<=end:
        gaps.append([cursor,end])
    region=Counter()
    for t in totals.values():
        region.update({k:v for k,v in t.items() if not k.startswith('route/')})
    checkpoints=db.execute('SELECT tick,data,live FROM samples WHERE tick BETWEEN ? AND ? ORDER BY tick DESC LIMIT 1',(start,end)).fetchone()
    latest=None
    if checkpoints:
        tick,data,live_blob=checkpoints
        m,live=unpack(data),unpack(live_blob)
        latest={'memoryTick':tick,'liveTick':live and live['tick'],'bucket':m['samples'][-1]['bucket'] if m['samples'] else None,
                'alerts':m['alerts'],'rooms':{}}
        for n,r in m['colonies'].items():
            b=r.get('budget') or {}
            ops=(r.get('expansion') or {}).get('remotes',[])
            policy=(live or {}).get('rooms',{}).get(n,{})
            latest['rooms'][n]={'level':r.get('level'),'storage':(m['storage'] or {}).get(n),'terminal':None,
                'progress':None,'progressTotal':None,'current':None,'desired':None,'affordable':None,
                'floor':b.get('reserveFloor'),'target':b.get('reserveTarget'),'recovery':b.get('recovery'),
                'investment':r.get('investment'),'replacementProvision':r.get('replacementReserve'),
                'spawnReason':r.get('reason'),'capacityReason':(r.get('expansion') or {}).get('capacityReason'),
                'operations':[{k:op.get(k) for k in ('room','sourceId','reason','retiring','delivered','spawnEnergy','deliverySample','startupPaid')} |
                              {'deliveredLessCrew':op['delivered']-op['spawnEnergy'] if 'delivered' in op and 'spawnEnergy' in op else None}
                              for op in ops],**policy}
    ticks=sum(b-a+1 for a,b in covered)
    return {'requested':[start,end],'coveredTicks':ticks,'covered':covered,'missingOrUnresolvable':gaps,
            'totals':economics(region) if ticks else None,'rooms':{n:economics(t) for n,t in totals.items()},
            'performance':dict(performance)|{'meanCPU':performance['cpu']/ticks if ticks else None,
              'spawnUtilization':performance['busy']/performance['spawnCapacity'] if performance['spawnCapacity'] else None},
            'lastCheckpoint':latest,'unavailable':['raw remote harvest','exact repayment tick between checkpoints','local replacement-only spawn costs']}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory',type=Path)
    parser.add_argument('--from',dest='start',type=int)
    parser.add_argument('--to',dest='end',type=int)
    args=parser.parse_args()
    db=sqlite3.connect((args.directory/'economic.sqlite').resolve().as_uri()+'?mode=ro',uri=True)
    first,last=db.execute('SELECT MIN(start), MAX(end) FROM windows').fetchone()
    if first is None:
        parser.error('No archived windows')
    start=args.start if args.start is not None else first
    finished=db.execute("SELECT stop FROM run WHERE (SELECT MAX(tick) FROM samples)>=stop OR EXISTS (SELECT 1 FROM events WHERE detail='collection deadline reached')").fetchone()
    end=args.end if args.end is not None else (finished[0] if finished else last)
    if end<start:
        parser.error('Invalid tick range')
    print(json.dumps(report(db,start,end),indent=2))
