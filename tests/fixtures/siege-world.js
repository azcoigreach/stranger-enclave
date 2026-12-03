'use strict';
module.exports.loop=function(){
  require('bot').loop();
  const home=Game.rooms.W7N6;
  home.find(FIND_STRUCTURES).find(s=>s.structureType==='observer').observeRoom('W6N6');
  const m=Memory.enclave,c=m?.campaign||m?.lastPressureCampaign,room=Game.rooms.W6N6;
  const controller=room?.controller;
  const sample={t:Game.time,phase:c?.phase,reason:c?.reason,spent:c?.spent,losses:c?.losses,objective:c?.objective,
    assault:c?.assault,crew:c?.members.map(n=>[n,Game.creeps[n]?.pos]),alerts:m?.alerts,
    structures:room?.find(FIND_STRUCTURES).filter(s=>s.structureType==='spawn'||s.structureType==='tower'||s.hits<7000&&s.hits>0)
      .map(s=>[s.structureType,s.pos.x,s.pos.y,s.hits,s.store?.energy]),
    carriers:Object.values(Game.creeps).filter(b=>b.memory.role==='salvageHauler').map(b=>[b.name,b.pos,b.store,b.memory.task]),
    salvage:c?.salvage,pressure:c?.pressure,rank:m?.claimRanking?.rooms.find(r=>r.name==='W6N6')?.status,
    activeCampaign:Boolean(m?.campaign),claim:m?.claimMission?.id,pressureAttempt:c?.pressure?.lastAttempt,gcl:Game.gcl.level,
    controller:controller&&[controller.owner?.username,controller.level,controller.ticksToDowngrade,controller.upgradeBlocked]};
  if(Game.time<220||Game.time%20===0||c?.pressure?.lastAttempt===Game.time||c?.pressure?.lastAttempt===Game.time-1||controller?.level!==Memory.previousLevel)console.log('OBS '+JSON.stringify(sample));
  Memory.previousLevel=controller?.level;
};
