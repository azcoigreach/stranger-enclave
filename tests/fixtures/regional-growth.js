'use strict';
let generation;
module.exports.loop=function(){
  const mem=require('core.memory').initialize(),home='W7N6',middle='W6N6',edge='W6N5',mine='W7N5';
  if(!Memory.seeded){
    Memory.seeded=true;
    // The mature sponsor was the first colony in this established multi-room scenario.
    mem.home=home;
    const source=Game.rooms[mine].find(FIND_SOURCES)[0];
    for(const name of ['collector','producer'])Object.assign(Game.creeps[name].memory,{targetRoom:mine,sourceId:source.id,home});
    for(const name of ['inside-courier','inside-builder'])Game.creeps[name].memory.home=middle;
    Game.creeps['edge-builder'].memory.home=edge;
    mem.colonies[home]={expansion:{reason:'ACTIVE',remotes:[{room:mine,sourceId:source.id,travel:50,carry:22,reserve:true,
      grossIncome:10,checked:0,delivered:0,spawnEnergy:0,reason:'ACTIVE'}]}};
  }
  if(!generation)generation=Memory.generations=(Memory.generations||0)+1;
  require('bot').loop();
  if(Game.time%25)return;
  const op=mem.colonies[home].expansion.remotes[0], mission=mem.claimMission;
  const rooms=[home,middle,edge].map(n=>{
    const r=Game.rooms[n],c=mem.colonies[n];
    return {name:n,bank:r.storage?.store.energy,floor:c.budget?.reserveFloor,rcl:r.controller.level,progress:r.controller.progress,
      built:r.find(FIND_MY_STRUCTURES).length,flows:c.tradeFlows,bridge:c.incomeBridge,relief:c.relief?.worker,
      reason:c.expansion?.capacityReason,growth:c.growth,terminal:r.terminal?.store.energy};
  });
  console.log('OBS '+JSON.stringify({t:Game.time,generation,alerts:mem.alerts,rooms,delivered:op?.delivered,spent:op?.spawnEnergy,
    gross:op?.deliverySample?.rate,mine:op?.reason,incident:mem.defense?.rooms[mine]?.reason,claimed:Game.rooms[mine]?.controller?.my,
    decision:mem.claimDecision?.reason,firstSpawn:Game.rooms[mine]?.find(FIND_MY_SPAWNS).length,site:mission?.child?.progress}));
};
