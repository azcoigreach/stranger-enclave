'use strict';
module.exports.loop=function(){
  require('bot').loop();
  const room=Object.values(Game.rooms).find(r=>r.controller?.my);
  const observer=room?.find(FIND_STRUCTURES).find(s=>s.structureType==='observer');
  if(observer)observer.observeRoom('W6N6');
  const m=Memory.enclave;
  if('SCENARIO_VARIANT'==='mineral'&&m)m.mineralNeeds=['H'];
  const outside=Object.values(Game.creeps).find(c=>c.memory.role==='keeperMiner'&&
    c.room.name==='W6N6'&&c.memory.task==='KEEPER_WORK');
  if(Game.time>=1250&&!Memory.gap&&outside){
    const guard=Object.values(Game.creeps).find(c=>c.memory.role==='keeperGuard');
    if(guard){Memory.gap=Game.time;guard.suicide();console.log('GAP '+Game.time);}
  }
  if(Game.time%20===0||Memory.gap&&Game.time-Memory.gap<15||m?.campaign?.phase!==Memory.prevPhase){
    console.log('OBS '+JSON.stringify({t:Game.time,keeper:m?.keeper,campaign:m?.campaign,
      spawn:m?.colonies[room?.name]?.reason,alerts:m?.alerts,
      crew:Object.values(Game.creeps).filter(c=>c.memory.role?.startsWith('keeper')||c.memory.role?.startsWith('campaign'))
        .map(c=>[c.name,c.pos,c.memory.task,c.ticksToLive])}));
    Memory.prevPhase=m?.campaign?.phase;
  }
};
