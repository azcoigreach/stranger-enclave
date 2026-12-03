'use strict';
module.exports.loop=function(){
  require('bot').loop();
  Game.rooms.W7N6.find(FIND_STRUCTURES).find(s=>s.structureType==='observer').observeRoom('W6N6');
  const m=Memory.enclave,r=Game.rooms.W6N6,ctrl=r?.controller;
  if(!Memory.seeded&&m&&ctrl){
    Memory.seeded=true;
    m.campaign={home:'W7N6',room:'W6N6',owner:ctrl.owner.username,phase:'recovery',reason:'OBJECTIVE_CLEARED',signature:'fixture',retry:'NEW_OBJECTIVE',
      budget:1200,spent:1200,lossLimit:1,minimum:1,members:['escort'],losses:0,rally:{roomName:'W7N6',x:45,y:25},started:1,progress:1,bestHits:100};
  }
  const c=m?.campaign||m?.lastPressureCampaign,p=c?.pressure;
  if(Game.time%20===0||p?.lastAttempt===Game.time||ctrl?.level!==Memory.level||p?.lastAttempt===Game.time-1)
    console.log('OBS '+JSON.stringify({t:Game.time,phase:c?.phase,reason:c?.reason,p,spent:c?.spent,controller:ctrl&&[ctrl.owner?.username,ctrl.level,ctrl.ticksToDowngrade,ctrl.upgradeBlocked],claim:m.claimMission,rank:m.claimRanking?.rooms.find(e=>e.name==='W6N6')?.status,spawn:m.colonies.W7N6?.reason,alerts:m.alerts}));
  Memory.level=ctrl?.level;
};
