"""Two production exit fragments joined by a synthetic southeast highway corner."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
objs.clear()
start = 'E47S19'
routes = [
    [(47,19),(47,20),(48,20),(48,19),(49,19)],
    [(48,20),(49,20),(50,20)] + [(50,y) for y in range(19,13,-1)] + [(49,14)]
]
links = {frozenset(pair) for route in routes for pair in zip(route, route[1:])}
room_terrain = {}
for a,b in sorted(set().union(*links)):
    name = f'E{a}S{b}'
    def tile(x,y):
        if 0<x<49 and 0<y<49:
            return '0'
        other = (a+int(x==49)-int(x==0), b+int(y==49)-int(y==0))
        gateway = 20<=y<=30 or 20<=x<=30
        return '0' if gateway and frozenset(((a,b),other)) in links else '1'
    room_terrain[name] = ''.join(tile(x,y) for y in range(50) for x in range(50))
    if name == start:
        obj('controller',20,20,name,level=4,user=owner,progress=0,downgradeTime=200001)
        obj('spawn',25,25,name,name='Station',user=owner,hits=5000,hitsMax=5000,
            store={'energy':300},storeCapacityResource={'energy':300})
        for i in range(5):
            obj('extension',30+i,22,name,user=owner,hits=1000,hitsMax=1000,
                store={'energy':50},storeCapacityResource={'energy':50})
        for i in range(2):
            creep('local'+str(i),'bootstrap',['work','carry','move'],23+i,22,name)
            objs[-1]['ageTime']=2001
        creep('survey','scout',['move'],25,26,name)
        objs[-1]['ageTime']=2001
    elif a!=50 and b!=20:
        obj('controller',20,20,name,level=0)
    if a!=50 and b!=20:
        obj('source',27,24,name,energy=1500,energyCapacity=1500)

def configure_database(d,cs):
    for table,key in [('rooms','_id'),('rooms.terrain','room')]:
        rows=cs[table]['data']
        del rows[len(room_terrain):]
        for row,name in zip(rows,room_terrain):
            row[key]=name
            if key=='_id':
                row.update(bus=name.startswith('E50') or name.endswith('S20'),sourceKeepers=False)

(dest/'observation-hook.cjs').write_text("""
module.exports=async(storage,s)=>{
  if(s.t===70)await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'highway-reset');
};""")
