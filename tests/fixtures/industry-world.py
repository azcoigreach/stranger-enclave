"""Two owned RCL6 rooms with the ordinary energy workforce and a mineral production order."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
controller = next(o for o in objs if o['type'] == 'controller')
controller['level'] = 5 if variant == 'progression' else 6
if variant == 'progression':
    next(o for o in objs if o['type']=='storage')['store']['energy']=900000
    observer=next(o for o in objs if o['type']=='observer')
    observer.update(type='road',hits=5000,hitsMax=5000)
    for i in range(20):
        obj('extension',5+2*(i%10),14+2*(i//10),user=owner,hits=1000,hitsMax=1000,
            store={'energy':50},storeCapacityResource={'energy':50})
    for i in range(4):
        obj('tower',22+i,12,user=owner,hits=3000,hitsMax=3000,store={'energy':1000},storeCapacityResource={'energy':1000})
for o in objs:
    if o['type'] == 'extension':
        o.update(store={'energy': 50}, storeCapacityResource={'energy': 50})
obj('tower', 39, 21, user=owner, hits=3000, hitsMax=3000, store={'energy':1000}, storeCapacityResource={'energy':1000})
for x,y in [(44,26),(39,23)]:
    obj('link',x,y,user=owner,hits=1000,hitsMax=1000,store={},storeCapacityResource={'energy':800})
obj('mineral', 32, 23, mineralType='O', mineralAmount=25 if variant == 'operations' else 2000, density=1)
if variant in ('unassisted','funding'):
    next(o for o in objs if o['type']=='storage')['store']['energy'] = 99500 if variant == 'funding' else 800000
    obj('source',34,29,energy=3000,energyCapacity=3000)
obj('controller',30,25,remote,user=owner,level=6,progress=0,downgradeTime=100001)
obj('storage',26,24,remote,user=owner,hits=10000,hitsMax=10000,
    storeCapacity=1000000,store={'energy':100000 if variant=='fees' else 300000,'H':250,'U':120})
obj('terminal',26,26,remote,user=owner,hits=3000,hitsMax=3000,
    storeCapacity=300000,store={'energy':1,'H':40} if variant=='fees' else
    {'energy':1000,'U':120,'H':250} if variant=='unassisted' else {})
if variant!='fees':
    creep('supplier','industryHauler',['carry','move']*4,25,25,remote)
if variant in ('operations','batch','fees'):
    obj('terminal',34,22,user=owner,hits=3000,hitsMax=3000,storeCapacity=300000,store={})
    obj('extractor',32,23,user=owner,hits=500,hitsMax=500)
    minerals = ['Z',None,None]
    if variant == 'batch':
        minerals = ['OH','UH',None]
        next(o for o in objs if o['type']=='storage' and o['room']==home)['store'].update(H=1000,O=500,U=500)
    for (x,y),mineral in zip([(35,22),(36,23),(35,24)],minerals):
        amounts = {mineral:500 if variant=='batch' else 10} if mineral else {}
        caps = {mineral:3000,'energy':2000} if mineral else {'energy':2000}
        obj('lab',x,y,user=owner,hits=500,hitsMax=500,store=amounts,
            storeCapacityResource=caps,storeCapacity=None if mineral else 5000)
    creep('lab-tech','industryHauler',['carry','move']*4,36,22)
    creep('oxygen-miner','mineralMiner',['work']*5+['carry']+['move']*3,32,24)
# Accelerate only building progress in the construction variant. The bot must place
# every site and its builders must deliver the final work in the real engine.
(dest/'observation-hook.cjs').write_text("""
let restarted=false, acceleratedRegen=false, downgrade=false, restored=false;
module.exports=async function(storage,sample){
  if(sample.variant==='funding' && sample.buildings.includes('extractor') && sample.delivered?.O>0)process.exit(0);
  if(sample.variant==='unassisted' && sample.storage.UH2O>=20 && sample.buildings.length===5 && !sample.sites.length)process.exit(0);
  if(sample.variant==='progression'){
    const labs=sample.buildings.filter(t=>t==='lab').length;
    const next=sample.level===5 && sample.t>=40 ? 6 :
      sample.level===6 && sample.buildings.length===5 ? 7 :
      sample.level===7 && labs===6 && sample.buildings.includes('factory') ? 8 : 0;
    if(next)await storage.db['rooms.objects'].update({room:'W7N6',type:'controller'},{$set:{level:next}});
    if(sample.level===8 && labs===10 && ['observer','powerSpawn','factory'].every(t=>sample.buildings.includes(t)))process.exit(0);
  }
  if(sample.variant==='construction' || sample.variant==='progression'){
    for(const s of sample.sites) if(s.left>500)
      await storage.db['rooms.objects'].update({_id:s.id},{$set:{progress:s.total-500}});
  }
  if(sample.variant==='operations' && !downgrade && sample.carriedO>0){
    downgrade=true;
    await storage.db['rooms.objects'].update({room:'W7N6',type:'controller'},{$set:{level:5,progress:0}});
  }
  if(sample.variant==='operations' && sample.level===5 && sample.delivered?.O>0 && !restored){
    restored=true;
    await storage.db['rooms.objects'].update({room:'W7N6',type:'controller'},{$set:{level:6}});
  }
  if(sample.variant==='operations' && !acceleratedRegen && sample.mineral===0){
    acceleratedRegen=true;
    await storage.db['rooms.objects'].update({room:'W7N6',type:'mineral'},{$set:{nextRegenerationTime:sample.t+8}});
  }
  if(sample.variant==='batch' && sample.storage.UH2O===1000)process.exit(0);
  const restartBatch = sample.variant==='batch' && sample.labs.some(l=>l.UH2O>=50);
  if(!restarted && (sample.variant==='batch' ? restartBatch : sample.shipment || sample.sites.length)){
    restarted=true;
    if(restartBatch)await storage.db['rooms.objects'].insert({type:'creep',name:'visitor',room:'W7N6',x:10,y:10,
      user:'VISITOR_OWNER',body:[{type:'move',hits:100}],hits:100,hitsMax:100,spawning:false,
      fatigue:0,ageTime:sample.t+6,store:{},storeCapacity:0});
    await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'industry-fixture');
  }
};
""".replace('VISITOR_OWNER',foe))
