"""Recovering RCL4 sponsor with surveyed adjacent territory and no remote crew."""
next(o for o in objs if o['type']=='controller').update(level=4,downgradeTime=40001)
next(o for o in objs if o['type']=='storage')['store']['energy']=21500 if variant=='tight' else 24500
extensions=[o for o in objs if o['type']=='extension']
for o in extensions[:20]:
    o['storeCapacityResource']['energy']=o['store']['energy']=50
obj('controller',8,20,remote,level=0)
source=obj('source',4,25,remote,energy=1500,energyCapacity=1500)
creep('surveyor','scout',['move'],5,25,remote)
for o in extensions[20:]: objs.remove(o)
if variant=='control': objs.remove(next(o for o in objs if o['_id']==source))
(dest/'observation-hook.cjs').write_text("""
let reset=false,raid=false;
module.exports=async(storage,s)=>{
 if(!reset && s.t>=600){reset=true;await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'investment');}
 if(!raid && s.t>=1900){raid=true;await storage.db['rooms.objects'].insert({room:'W6N6',type:'creep',name:'interruption',user:'FOE',
 x:10,y:20,body:[{type:'attack',hits:100}],hits:100,hitsMax:100,ageTime:s.t+12,spawning:false,fatigue:0,store:{},storeCapacity:0});}
};""".replace('FOE',foe))
