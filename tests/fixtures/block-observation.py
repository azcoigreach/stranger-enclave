"""Exercise the #106 owned-room footprint on ordinary launcher terrain and costs."""
import re

# E43S18 -> W7N6. Preserve cardinal adjacency, source counts and RCL.
def private(ex, sy):
    return f'W{50-ex}N{24-sy}'

seed_child, seed_mine = child, mine
middle, child, mine = private(42,18), private(42,17), private(43,17)
rename = {remote:middle, seed_child:child, seed_mine:mine}
for o in objs:
    o['room'] = rename.get(o['room'], o['room'])
    o['x'], o['y'] = 49-o['x'], 49-o['y']
hook = dest/'observation-hook.cjs'
hook.write_text(hook.read_text().replace(seed_mine, mine).replace('x:20,y:10','x:29,y:39'))

# Settlements match the read-only shard0 census at 79,911,761. Other structures,
# workforce, stocks and geography are controlled fixture inputs.
census = [(42,18,6,2), (43,18,6,2), (42,19,6,2), (41,18,4,1),
          (41,16,3,1), (41,17,4,1), (41,19,4,2), (47,19,3,2),
          (44,18,2,1), (42,17,3,2), (41,15,2,2)]
rooms = {private(x,y) for x,y,_,_ in census}
for ex,sy,level,sources in census:
    room = private(ex,sy)
    if room not in (home,middle,child):
        obj('controller',24,24,room,user=owner,level=level,progress=0,downgradeTime=20001)
        obj('spawn',26,26,room,user=owner,name='Census-'+room,hits=5000,hitsMax=5000,
            storeCapacityResource={'energy':300},store={'energy':300})
        if level >= 4:
            obj('storage',27,25,room,user=owner,hits=10000,hitsMax=10000,storeCapacity=1000000,store={'energy':75000})
        if level == 6:
            obj('terminal',28,25,room,user=owner,hits=3000,hitsMax=3000,storeCapacity=300000,store={})
        for i in range(2):
            creep(f'census-{room}-{i}','bootstrap',['work','carry','move']*2,22+i,24,room)
    existing = sum(o['room']==room and o['type']=='source' for o in objs)
    for i in range(existing,sources):
        obj('source',20+i*8,22,room,energy=3000,energyCapacity=3000)

# The other three observed frontier destinations are available for surveys.
for ex,sy in [(43,19),(42,16),(46,19)]:
    room = private(ex,sy)
    rooms.add(room)
    obj('controller',24,24,room,level=0)
    obj('source',28,22,room,energy=1500,energyCapacity=1500)
rooms.add(mine)
room_terrain = {}
for room in sorted(rooms):
    x,y = map(int,re.fullmatch(r'W(\d+)N(\d+)',room).groups())
    exits = {direction for direction,dx,dy in [('east',-1,0),('west',1,0),('north',0,1),('south',0,-1)]
             if f'W{x+dx}N{y+dy}' in rooms}
    room_terrain[room] = ''.join(tile(x,y,exits) for y in range(50) for x in range(50))
