"""Single-room storage approach from #207. No spawning or extra energy sources."""
owner=next(o['user'] for o in objs if o['type']=='spawn')
objs.clear()
walls={(37,11),(38,11),(37,12),(38,12)}
room_terrain={home:''.join('1' if (x,y)!=(49,21) and ((x,y) in walls or x in (0,49) or y in (0,49))
                          else '2' if (x,y)==(40,13) else '0' for y in range(50) for x in range(50))}
room_terrain[remote]='0'*2500
obj('controller',36,32,user=owner,level=6,progress=0,downgradeTime=100001)
obj('spawn',41,17,name='Home',user=owner,hits=5000,hitsMax=5000,
    store={'energy':300},storeCapacityResource={'energy':300})
obj('storage',39,13,user=owner,hits=10000,hitsMax=10000,storeCapacity=1000000,store={'energy':110772})
for x,y in [(38,13),(37,30)]:
    obj('link',x,y,user=owner,hits=1000,hitsMax=1000,cooldown=0,store={'energy':0},storeCapacityResource={'energy':800})
for x,y in [(38,14),(40,14),(41,13),(37,13),(37,15)]:
    obj('extension',x,y,user=owner,hits=1000,hitsMax=1000,store={'energy':50},storeCapacityResource={'energy':50})
for i,(x,y) in enumerate([(39,12),(40,12),(40,13)]):
    creep('out'+str(i),'remoteHauler',['carry','move']*8,x+5 if variant=='healthy' else x,y)
for i,(x,y) in enumerate([(40,11),(41,11),(41,12)],1):
    creep("queue"+str(i),"remoteHauler",["carry","move"],x,y)
creep('industry','industryHauler',['carry','move']*4,39,14)
creep('arrival','remoteHauler',['carry','move']*8,39,11)
objs[-1]['store']['energy']=400
creep('dist','distributor',['carry','move']*6,41,14)
creep('worker','bootstrap',['work','carry','move']*3,36,30)
(dest/'observation-hook.cjs').write_text("""
module.exports=async(storage,s)=>{
  if(s.t===5)await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'queue-reset');
};""")
