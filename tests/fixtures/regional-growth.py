"""An interior terminal colony, its pre-storage neighbor, and a frontier sponsor and mine."""
mine, child = 'W7N5', 'W6N5'
rooms = {home: {'east','south'}, remote: {'west','south'}, mine: {'north'}, child: {'north'}}
def tile(x,y,exits):
    if 0<x<49 and 0<y<49: return '0'
    if 20<=x<=30 and ((y==0 and 'north' in exits) or (y==49 and 'south' in exits)): return '0'
    if 20<=y<=30 and ((x==0 and 'west' in exits) or (x==49 and 'east' in exits)): return '0'
    return '1'
room_terrain={n:''.join(tile(x,y,exits) for y in range(50) for x in range(50)) for n,exits in rooms.items()}
owner=next(o['user'] for o in objs if o['type']=='spawn')
next(o for o in objs if o['type']=='controller').update(level=6,downgradeTime=100001)
next(o for o in objs if o['type']=='storage')['store']['energy']=240000
obj('terminal',44,25,user=owner,hits=3000,hitsMax=3000,storeCapacity=300000,store={'energy':3000})
obj('controller',10,34,remote,user=owner,level=6,progress=0,downgradeTime=100001)
obj('spawn',9,35,remote,user=owner,name='Interior',hits=5000,hitsMax=5000,storeCapacityResource={'energy':300},store={'energy':300})
obj('storage',9,34,remote,user=owner,hits=10000,hitsMax=10000,storeCapacity=1000000,store={'energy':100100})
obj('terminal',8,34,remote,user=owner,hits=3000,hitsMax=3000,storeCapacity=300000,store={})
obj('tower',8,35,remote,user=owner,hits=3000,hitsMax=3000,storeCapacityResource={'energy':1000},store={'energy':1000})
for i in range(10):
    obj('extension',8+i,37,remote,user=owner,hits=1000,hitsMax=1000,storeCapacityResource={'energy':50},store={'energy':50})
obj('source',13,35,remote,energy=3000,energyCapacity=3000)
obj('controller',23,8,child,user=owner,level=3,progress=0,downgradeTime=20000)
obj('spawn',24,9,child,user=owner,name='Edge',hits=5000,hitsMax=5000,storeCapacityResource={'energy':300},store={'energy':100})
obj('source',31,12,child,energy=3000,energyCapacity=3000)
obj('controller',24,8,mine,level=0)
obj('source',25,8,mine,energy=1500,energyCapacity=1500)
creep('collector','remoteHauler',['carry','move']*8,26,8,mine)
creep('producer','remoteMiner',['work','move']*5,25,9,mine)
creep('courier','industryHauler',['carry','move']*6,44,26)
creep('inside-courier','industryHauler',['carry','move']*6,8,33,remote)
creep('inside-builder','bootstrap',['work','carry','move']*3,12,35,remote)
creep('edge-builder','bootstrap',['work','carry','move']*2,24,10,child)
(dest/'observation-hook.cjs').write_text("""
let reset=false, raid=false, claim=false;
module.exports=async(storage,s)=>{
  if(!reset && s.t>=600){reset=true;await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'growth-fixture');}
  if(!raid && s.t>=900){
    raid=true;await storage.db['rooms.objects'].insert({room:'W7N5',type:'creep',name:'interruption',user:'FOE',
      x:20,y:10,body:[{type:'attack',hits:100}],hits:100,hitsMax:100,ageTime:s.t+10,spawning:false,fatigue:0,store:{},storeCapacity:0});
  }
  if(!claim && s.t>=4600){claim=true;await storage.db.users.update({_id:'OWNER'},{$set:{gcl:100000000}});}
};
""".replace('FOE',foe).replace('OWNER',owner))

if variant == 'footprint':
    import runpy
    from pathlib import Path
    room_terrain = runpy.run_path(str(Path(__file__).with_name('block-observation.py')),
                                  init_globals=globals())['room_terrain']
