'use strict';
module.exports.loop=function(){
  require('bot').loop();
  const home=Game.rooms.W7N6,remote=Game.rooms.W6N6,m=Memory.enclave;
  home.find(FIND_STRUCTURES).find(s=>s.structureType==='observer').observeRoom('W6N6');
  if(!remote)return;
  const source=remote.find(FIND_SOURCES)[0],record=m.colonies.W7N6;
  if('SCENARIO_VARIANT'!=='survey-access'&&!Memory.seeded){
    Memory.seeded=true;
    const op={sourceId:source.id,room:remote.name,travel:20,carry:4,checked:-100,delivered:0,spawnEnergy:0,reason:'ACTIVE'};
    record.expansion={reason:'ACTIVE',remotes:[op],remote:op};
    for(const name of ['route-miner','route-hauler','route-reserver'].filter(n=>Game.creeps[n]))Object.assign(Game.creeps[name].memory,{targetRoom:remote.name,sourceId:source.id});
  }
  const walls=remote.find(FIND_STRUCTURES).filter(s=>s.structureType==='constructedWall');
  const events=home.getEventLog().filter(e=>e.event===EVENT_TRANSFER&&e.objectId===Game.creeps['route-hauler']?.id&&e.data.targetId===home.storage.id);
  Memory.deposit=(Memory.deposit||0)+events.reduce((n,e)=>n+e.data.amount,0);
  const crew=Object.values(Game.creeps).filter(c=>['remoteMiner','remoteHauler','reserver','claimer','pioneer'].includes(c.memory.role));
  console.log('OBS '+JSON.stringify({t:Game.time,access:m.intel[remote.name]?.wallAccess?.blocked,job:m.passage,last:m.lastPassage,deposit:Memory.deposit,
    chosen:walls.find(w=>w.pos.y===25)?.hits,count:walls.length,otherIntact:walls.filter(w=>w.pos.y!==25).every(w=>w.hits===250000),
    reserved:remote.controller.reservation?.ticksToEnd,op:record.expansion?.remotes?.[0]?.reason,claim:m.claimDecision?.reason,mission:m.claimMission?.phase,gcl:Game.gcl.level,
    crew:crew.map(c=>[c.name,c.memory.role,c.pos,c.store.energy]),alerts:m.alerts}));
};
