obj('controller',16,26,remote,user=foe,level=2,progress=0,downgradeTime=100000)
obj('source',6,32,remote,energy=3000,energyCapacity=3000)
creep('escort','campaignSkirmisher',['ranged_attack','heal','move','move'],6,24,remote)
obj('ruin',9,25,remote,structureType='storage',structureId='fixture-cache',destroyTime=1,decayTime=350,store={'energy':550,'H':320},user=foe)
obj('tombstone',8,25,remote,creepBody=['carry','move'],creepId='fallen',creepName='fallen',creepTicksToLive=10,creepSaying='',deathTime=1,decayTime=260,store={'O':70},user=foe)
obj('energy',9,26,remote,resourceType='energy',energy=400)
(dest/'observation-hook.cjs').write_text("""
let restarted=false;
module.exports=async function(storage,sample){
  if(!restarted&&sample.carriers.some(([,pos,cargo])=>pos.roomName==='W6N6'&&Object.values(cargo).some(n=>n>0))){
    restarted=true;
    await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'fixture');
  }
};
""")
