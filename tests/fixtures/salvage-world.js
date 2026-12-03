'use strict';
let generation=0;
module.exports.loop=function(){
  require('bot').loop();
  const m=Memory.enclave;
  if(!Memory.seeded&&m){
    Memory.seeded=true;
    m.campaign={home:'W7N6',room:'W6N6',owner:Game.rooms.W6N6.controller.owner.username,phase:'recovery',reason:'OBJECTIVE_CLEARED',signature:'fixture',retry:'NEW_OBJECTIVE',
      budget:1200,spent:1200,lossLimit:1,minimum:1,members:['escort'],losses:0,rally:{roomName:'W7N6',x:45,y:25},started:1,progress:1,bestHits:100};
  }
  if(!generation)generation=Memory.generation=(Memory.generation||0)+1;
  const carriers=Object.values(Game.creeps).filter(c=>c.memory.role==='salvageHauler');
  const events=Game.rooms.W7N6.getEventLog().filter(e=>e.event===EVENT_TRANSFER&&carriers.some(c=>c.id===e.objectId)&&e.data.targetId===Game.rooms.W7N6.storage.id);
  console.log('OBS '+JSON.stringify({t:Game.time,generation,s:m?.campaign?.salvage,events,alerts:m?.alerts,
    carriers:carriers.map(c=>[c.name,c.pos,c.store])}));
};
