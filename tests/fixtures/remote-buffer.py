"""Pre-storage RCL 3 sponsor at full extension capacity with a neutral adjacent mine."""
owner=next(o['user'] for o in objs if o['type']=='spawn')
next(o for o in objs if o['type']=='controller').update(level=3,downgradeTime=20001)
extensions=[o for o in objs if o['type']=='extension']
for o in extensions[:10]:o.update(store={'energy':50},storeCapacityResource={'energy':50})
for o in extensions[10:]+[o for o in objs if o['type'] in ('storage','observer')]:
    o.update(type='road',hits=5000,hitsMax=5000,nextDecayTime=1000)
obj('controller',14,25,remote,level=0)
obj('source',12,25,remote,energy=1500,energyCapacity=1500)
creep('collector','remoteHauler',['carry','move']*7,12,24,remote)
creep('producer','remoteMiner',['work','move']*5,11,24,remote)
(dest/'observation-hook.cjs').write_text("""
let restart=false;
module.exports=async(storage,s)=>{if(!restart && s.site){restart=true;await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'buffer');}};
""")
