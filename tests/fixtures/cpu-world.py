"""Established colonies at four scales, five mines and one highway-only survey target."""
owner = next(o['user'] for o in objs if o['type']=='spawn')
objs.clear()
homes = dict(zip(['W7N6','W8N6','W9N6','W9N5','W9N4','W8N4','W7N4','W6N4','W5N4','W4N4','W3N4','W3N1'],
                 [6,6,6,5,4,4,5,4,3,4,4,3]))
# Keep the original 12-room regression available. Add a low-stock regional receiver.
scale = int(variant.split('-')[-1]) if '-' in variant else 12
assert scale in (12, 13, 15, 20, 24)
extra = ['W6N6','W5N6','W4N6','W3N6','W2N6','W2N5','W2N4','W2N3','W3N3','W4N3','W5N3','W6N3']
homes.update(dict.fromkeys(extra[:scale-12], 4))
mines = ['W7N7','W8N7','W9N7','W9N3','W8N3']
rooms = [(a,b) for a in range(1,10) for b in range(1,10)] + [(a,0) for a in range(1,6)]
room_terrain = {}
for a,b in rooms:
    room=f'W{a}N{b}'
    def tile(x,y):
        if room==home and 9<=x<=11 and 29<=y<=31 and (x,y)!=(11,30):
            return '1'
        if 0<x<49 and 0<y<49:
            return '0'
        other=(a+(x==0)-(x==49),b+(y==0)-(y==49))
        if (1,1) in ((a,b),other) and (1,0) not in ((a,b),other):
            return '1'
        return '0' if other in rooms and (20<=x<=30 or 20<=y<=30) else '1'
    room_terrain[room]=''.join(tile(x,y) for y in range(50) for x in range(50))
    if room not in homes:
        if b:
            obj('controller',22,12,room,level=0)
            obj('source',25,40,room,energy=1500,energyCapacity=1500)
        continue
    level=homes[room]
    obj('controller',35,15,room,level=level,user=owner,progress=0,downgradeTime=200001)
    def structure(kind,x,y,cap,hits,**kw):
        obj(kind,x,y,room,user=owner,hits=hits,hitsMax=hits,store={'energy':cap},storeCapacityResource={'energy':cap},**kw)
    structure('spawn',25,25,300,5000,name='Station'+room)
    structure('tower',26,25,1000,3000)
    for i in range(10*(level-2)):
        structure('extension',12+2*(i%10),8+2*(i//10),50,1000)
    if level>=4:
        obj('storage',25,24,room,user=owner,hits=10000,hitsMax=10000,storeCapacity=1000000,store={'energy':5000 if scale>12 and room=='W8N6' else 180000})
    if level==6:
        obj('terminal',26,24,room,user=owner,hits=3000,hitsMax=3000,storeCapacity=300000,store={'energy':5000})
    def worker(name,role,body,x,y):
        creep(name+room,role,body,x,y,room)
        objs[-1]['ageTime']=400+(len(objs)*73)%1100
    for i,x in enumerate([10,40]):
        obj('source',x,30,room,energy=3000,energyCapacity=3000)
        worker(str(i)+'mine','miner',['work']*5+['move'],x+(2 if room==home and not i else 1),30)
        for j in range(3):
            worker(str(i)+'haul'+str(j),'hauler',['carry','move']*4,x+1+j,30 if not j and room==home and not i else 31)
    for i in range(5):
        worker('build'+str(i),'bootstrap',['work','carry','move']*2,30+i,17)
    worker('feed','distributor',['carry','move']*5,25,23)
    worker('repair','engineer',['work','carry','move','move']*2,26,23)
for mine in mines:
    creep('dig'+mine,'remoteMiner',['work','move']*5,25,41,mine)
    for i in range(3):
        creep('carry'+str(i)+mine,'remoteHauler',['carry','move']*6,24+i,42,mine)
for name in ['W3N1','W8N4','W7N6','W5N4']:
    creep('survey'+name,'scout',['move'],25,35,name)

def configure_database(d,cs):
    next(u for u in cs['users']['data'] if u['_id']==owner).update(cpu=260,cpuAvailable=9000)
    for table,key in [('rooms','_id'),('rooms.terrain','room')]:
        rows=cs[table]['data']
        del rows[len(room_terrain):]
        for row,name in zip(rows,room_terrain):
            row[key]=name
            if key=='_id':
                row.update(bus=name.endswith('N0'),sourceKeepers=False)

(dest/'observation-hook.cjs').write_text("""
module.exports=async(storage,s)=>{
  if(s.t===600)await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'cpu-reset');
  if(s.t===900)await storage.db['rooms.objects'].insert({room:'W8N6',type:'creep',name:'raid',user:'FOE',
    x:23,y:23,body:[{type:'attack',hits:100}],hits:100,hitsMax:100,ageTime:s.t+20,spawning:false,fatigue:0,store:{},storeCapacity:0});
  if(s.t===1000)for(const [i,parts] of [[0,['ranged_attack',...Array(24).fill('move')]],[1,Array(25).fill('heal')]]){
    await storage.db['rooms.objects'].insert({room:'W9N6',type:'creep',name:'siege'+i,user:'FOE',
      x:20+i,y:48,body:parts.map(type=>({type,hits:100})),hits:2500,hitsMax:2500,ageTime:s.t+220,spawning:false,fatigue:0,store:{},storeCapacity:0});
  }
};
""".replace('FOE',foe))
