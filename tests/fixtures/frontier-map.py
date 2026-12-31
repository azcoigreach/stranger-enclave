"""Observed exits and sponsors, synthetic interiors. No administrative vision."""
from pathlib import Path
import copy

data = json.loads(Path(__file__).with_suffix('.json').read_text())
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
objs.clear()
room_terrain = {}
ring = set()
def name(x, y):
    return f'W{50-x}N{20-y}' if variant == 'shifted' else f'E{x}S{y}'

for source, exits in data['exits'].items():
    x,y = map(int, source[1:].split('S'))
    room = name(x,y)
    tiles = ['0'] * 2500
    for i in range(50):
        for offset, dx, dy in [(i,0,-1),(2450+i,0,1),(50*i,-1,0),(50*i+49,1,0)]:
            if not 18 <= i <= 32 or f'E{x+dx}S{y+dy}' not in exits:
                tiles[offset]='1'
    room_terrain[room]=''.join(tiles)
    if x in (40,50) or y in (10,20):
        ring.add(room)
        continue
    if source in data['homes']:
        obj('controller',20,20,room,level=4,user=owner,progress=0,downgradeTime=200001)
        obj('spawn',25,25,room,name='Station'+room,user=owner,hits=5000,hitsMax=5000,
            store={'energy':300},storeCapacityResource={'energy':300})
        for i in range(5):
            obj('extension',30+i,22,room,user=owner,hits=1000,hitsMax=1000,
                store={'energy':50},storeCapacityResource={'energy':50})
        for i in range(2):
            creep('local-'+room+'-'+str(i),'bootstrap',['work','carry','move'],26,24+i,room)
            objs[-1]['ageTime']=6001
    else:
        obj('controller',20,20,room,level=0)
    obj('source',27,24,room,energy=1500,energyCapacity=1500)

def configure_database(d,cs):
    for table,key in [('rooms','_id'),('rooms.terrain','room')]:
        rows=cs[table]['data']
        template=rows[0]
        rows.clear()
        for i,room in enumerate(room_terrain,1):
            row=copy.deepcopy(template)
            row.update({'$loki':i,key:room})
            if table=='rooms':
                row.update(bus=room in ring,sourceKeepers=False,status='normal')
            else:
                row['_id']=f'{i:024x}'
            rows.append(row)
