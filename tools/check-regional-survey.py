"""Compare two complete native regional-survey runs. Use only resolved visibility, positions and accepted purchases."""
import argparse
from collections import Counter, defaultdict, deque
import json
from pathlib import Path
from statistics import mean, median

ALL = {f'W{x}N{y}' for x in range(1,10) for y in range(1,10)}
SAFE = ALL - {'W1N1','W5N5','W7N7'}  # Isolated, keeper lair, foreign controller.

def measure(path):
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    assert [s['t'] for s in rows] == list(range(1,4501))
    homes = set(rows[0]['seen']) & SAFE
    assert len(homes)==11
    positions, crossings, last_seen = {}, defaultdict(lambda:deque(maxlen=3)), {}
    opportunities, visits, gaps = set(), set(), defaultdict(list)
    born = busy = duplicates = reversals = early_loss = expired = 0
    sweeps=[];this_sweep=set()
    max_scouts=0
    populations=[]
    coverage_by_deadline=defaultdict(Counter)
    coverage_by_sector=defaultdict(Counter)
    worst_after_discovery=None
    assigned_distance=[]; urgent_distance=[]
    last_target={}

    # Nearest sponsor by traversable native rooms. The fixture has cardinal doors except at W1N1.
    def xy(name):
        x,y=name[1:].split('N')
        return int(x),int(y)
    coords={xy(n):n for n in SAFE}
    hops=dict.fromkeys(homes,0);queue=deque(homes)
    while queue:
        room=queue.popleft();x,y=xy(room)
        for dx,dy in [(1,0),(-1,0),(0,1),(0,-1)]:
            n=coords.get((x+dx,y+dy))
            if n and n not in hops:hops[n]=hops[room]+1;queue.append(n)
    for row in rows:
        tick=row['t']
        for room in row['seen']:
            if room in last_seen and last_seen[room]!=tick-1:gaps[room].append(tick-last_seen[room])
            last_seen[room]=tick
        this_sweep.update(row['seen'])
        if SAFE<=this_sweep:
            sweeps.append(tick)
            this_sweep.clear()
        if sweeps:
            age=max(tick-last_seen[n] for n in SAFE)
            worst_after_discovery=max(worst_after_discovery or 0,age)
        if tick>3000:
            for n in SAFE-homes:
                limit=250 if hops[n]==1 else 3000 if hops[n]>=5 else 1500
                x,y=xy(n)
                zone=('N' if y>=5 else 'S')+('W' if x>=5 else 'E')
                for c in [coverage_by_deadline[limit],coverage_by_sector[zone]]:
                    c['observations']+=1
                    if n in last_seen and tick-last_seen[n]<=limit:c['fresh']+=1
        names=set()
        targets=Counter()
        for name,room,x,y,target,task,ttl in row['scouts']:
            names.add(name)
            if ttl is not None:visits.add(room)
            if target:
                targets[target]+=1
                if last_target.get(name)!=target and ttl is not None:
                    x,y=xy(room);a,b=xy(target)
                    distance=abs(x-a)+abs(y-b)
                    assigned_distance.append(distance)
                    if target=='W8N7':urgent_distance.append(distance)
            last_target[name]=target
            if name in positions:
                old,_,old_task=positions[name]
                if old!=room:
                    trace=crossings[name]
                    trace.append((old,room,tick))
                    if len(trace)==3:
                        a,b,c=trace
                        if a[0]==b[1] and a[1]==b[0] and a[:2]==c[:2] and c[2]-a[2]<=16:
                            reversals+=1
            positions[name]=(room,ttl,task)
        for name in list(positions.keys()-names):
            _,ttl,_=positions.pop(name)
            if ttl is not None and ttl<=1: expired+=1
            else:early_loss+=1
            crossings.pop(name,None)
        duplicates+=sum(max(0,v-1) for v in targets.values())
        max_scouts=max(max_scouts,len(names));populations.append(len(names))
        opportunities.update(row['opportunities'])
        born+=len(row['born']);busy+=row['busy']
    known=SAFE&last_seen.keys()
    ages=[4500-last_seen[n] for n in known]
    intervals=sorted(x for n,intervals in gaps.items() if n in SAFE-homes for x in intervals)
    return dict(uniqueScoutRooms=len(visits),safeReachable=len(SAFE),safeRoomsSeen=len(known),
                safeNonOwnedSeen=len(known-homes),unknownAtEnd=len(SAFE-known),coveragePct=100*len(known)/len(SAFE),
                firstComplete=sweeps[0] if sweeps else None,completeSweeps=sweeps,observedMedianAge=median(ages),observedMaxAge=max(ages),
                maxAgeAllSafe=max(ages) if SAFE==known else None,
                nonOwnedMedianAge=median([4500-last_seen[n] for n in known-homes]) if known-homes else None,
                medianReturnInterval=median(intervals) if intervals else None,maxReturnInterval=max(intervals,default=None),
                duplicateAssignmentTicks=duplicates,shortAlternatingCrossings=reversals,earlyLoss=early_loss,expired=expired,
                purchases=born,energy=50*born,spawnBusyTicks=busy,spawnCapacity=11*len(rows),maxScouts=max_scouts,
                eligibleSources=len(opportunities),meanCPU=mean(s['cpu'] for s in rows),endMemoryBytes=rows[-1]['bytes'],
                peakMemoryBytes=max(s['bytes'] for s in rows),medianScouts=median(populations),
                worstAgeAfterDiscovery=worst_after_discovery,
                medianAssignmentHops=median(assigned_distance) if assigned_distance else None,
                longPriorityAssignments=sum(d>=4 for d in urgent_distance),priorityAssignments=len(urgent_distance),
                sectorFreshPct={k:100*c['fresh']/c['observations'] for k,c in sorted(coverage_by_sector.items())},
                final1500FreshRoomTickPct={k:100*c['fresh']/c['observations'] for k,c in sorted(coverage_by_deadline.items())})

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('control',type=Path);p.add_argument('candidate',type=Path)
    args=p.parse_args()
    a,b=measure(args.control),measure(args.candidate)
    print(json.dumps({'control':a,'candidate':b},indent=2))
    assert b['safeRoomsSeen']==b['safeReachable'] and b['firstComplete']<3000
    assert len(b['completeSweeps'])>=2
    assert b['duplicateAssignmentTicks']==0 and b['shortAlternatingCrossings']<a['shortAlternatingCrossings']
    assert b['eligibleSources']>a['eligibleSources'] and b['earlyLoss']==0
