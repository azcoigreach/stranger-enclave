'use strict';
module.exports.loop=function(){
  const home=Object.values(Game.spawns)[0].room;
  const remoteName='W6N6';
  if(!Memory.seeded){
    const m=require('core.memory').initialize();
    const src=Game.rooms[remoteName].find(FIND_SOURCES)[0];
    for(const c of [Game.creeps.outMiner,Game.creeps.outHaul])Object.assign(c.memory,{targetRoom:remoteName,sourceId:src.id});
    m.colonies[home.name]={level:8, expansion:{remotes:[{room:remoteName,sourceId:src.id,checked:Game.time,
      routeValid:true,reason:'ACTIVE',travel:20,carry:6,delivered:0,spawnEnergy:0}]}};
    Memory.seeded=true;
  }
  require('bot').loop();
  home.find(FIND_MY_STRUCTURES).find(s=>s.structureType===STRUCTURE_OBSERVER)?.observeRoom(remoteName);
  const flow=home.getEventLog().filter(e=>e.event===EVENT_TRANSFER).map(e=>[Game.getObjectById(e.objectId)?.memory?.role,
    Game.getObjectById(e.data.targetId)?.structureType,e.data.amount]);
  const crew=[Game.creeps.outMiner,Game.creeps.outHaul].filter(Boolean);
  const homeEvacuations=home.find(FIND_MY_CREEPS).filter(c=>c.memory.home===home.name&&!c.memory.targetRoom&&c.memory.evacuation).length;
  const proof=Memory.proof || (Memory.proof={tower:0,spawn:0,rallied:{},returned:{},minedDuringVisit:false,evacuated:false});
  for(const [role,type,amount] of flow){
    if(['hauler','distributor'].includes(role) && (type==='tower'||type==='spawn'))proof[type]+=amount;
  }
  for(const c of crew){
    if(c.memory.evacuation)proof.evacuated=true;
    if(c.memory.evacuation?.rallied && c.room===home && c.pos.inRangeTo(Object.values(Game.spawns)[0],7) &&
       Math.min(c.pos.x,c.pos.y,49-c.pos.x,49-c.pos.y)>=3)proof.rallied[c.name]=true;
    if(proof.rallied[c.name] && c.room.name===remoteName && ['REMOTE_HARVEST','REMOTE_PICKUP'].includes(c.memory.task))proof.returned[c.name]=true;
    if(c.memory.task==='REMOTE_HARVEST' && c.room.find(FIND_HOSTILE_CREEPS).length)proof.minedDuringVisit=true;
  }
  if(homeEvacuations || Object.keys(Memory.enclave.alerts).length)throw Error('Unexpected home evacuation or bot alert');
  if(Game.time>=160){
    if(!proof.spawn || !proof.tower)throw Error('Missing resolved defense refill');
    if('SCENARIO_VARIANT'==='raid'){
      if(!proof.returned.outHaul || !proof.returned.outMiner)throw Error('Incomplete remote rendezvous or return');
    }else if(proof.evacuated || !proof.minedDuringVisit)throw Error('Unarmed visitor interrupted mining');
  }
  console.log('OBS '+JSON.stringify({t:Game.time,flow,crew:crew.map(c=>[c.name,c.pos,c.memory.task,c.memory.evacuation?.rallied]),
    homeEvacuations,
    miner:Game.creeps.miner?.memory.task,hostiles:home.find(FIND_HOSTILE_CREEPS).length,remoteMode:Memory.enclave.defense?.rooms[remoteName]?.mode,
    alerts:Object.keys(Memory.enclave.alerts)}));
};
