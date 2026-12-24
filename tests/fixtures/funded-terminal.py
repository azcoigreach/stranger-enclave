"""Set up a paid storage-to-terminal delivery in a disposable sponsor and recipient."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
next(o for o in objs if o['type'] == 'controller')['level'] = 6
next(o for o in objs if o['type'] == 'storage')['store']['energy'] = 100050 if variant=='partial' else 100900
obj('terminal',45,24,user=owner,hits=3000,hitsMax=3000,store={'energy':850} if variant=='partial' else {},storeCapacity=300000)
obj('controller',10,20,remote,user=owner,level=6,progress=0,downgradeTime=200001)
obj('storage',12,20,remote,user=owner,hits=10000,hitsMax=10000,store={'energy':10000},storeCapacity=1000000)
obj('terminal',12,21,remote,user=owner,hits=3000,hitsMax=3000,store={},storeCapacity=300000)
if variant!='partial':
    creep('courier','industryHauler',['carry']*20+['move']*10,44,24)
(dest/'observation-hook.cjs').write_text("""
let reset=false;
module.exports=async(storage,s)=>{
  if(s.result.funded && !reset){reset=true;await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'terminal-settlement');}
};""")
