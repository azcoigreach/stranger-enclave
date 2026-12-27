"""Small stock-engine sponsor for settled withdrawals, project ownership and spawn-pool refills."""
owner=next(o['user'] for o in objs if o['type']=='spawn')
next(o for o in objs if o['type']=='controller')['level']=6
next(o for o in objs if o['type']=='storage')['store']['energy']=103200
next(o for o in objs if o['type']=='spawn')['store']['energy']=299
for o in objs:
    if o['type']=='extension':
        o['store']['energy']=o['storeCapacityResource']['energy']=50
next(o for o in objs if o.get('name')=='engineer').update(x=45,y=26)
obj('source',34,29,energy=3000,energyCapacity=3000)
obj('terminal',45,24,user=owner,hits=3000,hitsMax=3000,store={},storeCapacity=300000)
creep('second','distributor',['carry']*5+['move']*5,44,25)
creep('courier','industryHauler',['carry']*2+['move']*2,44,26)
creep('direct','bootstrap',['carry']*4+['move']*4,43,25)
next(o for o in objs if o.get('name')=='direct')['store']['energy']=200
obj('controller',10,20,remote,level=0)
obj('source',4,25,remote,energy=1500,energyCapacity=1500)
(dest/'observation-hook.cjs').write_text("""
let reset=false,bank,restored=false;
module.exports=async(storage,s)=>{
 if(!bank)bank=await storage.db['rooms.objects'].findOne({room:'W7N6',type:'storage'});
 if(s.result.lost && !restored){restored=true;delete bank._id;delete bank.$loki;delete bank.meta;
   await storage.db['rooms.objects'].insert(bank);}
 if(s.t>=5 && !reset){reset=true;await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'economic-audit');}
};""")
