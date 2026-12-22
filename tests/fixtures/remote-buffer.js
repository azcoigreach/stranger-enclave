'use strict';
let generation;
module.exports.loop=function(){
  if(!generation)generation=Memory.generations=(Memory.generations || 0)+1;
  const mem=require('core.memory').initialize(),home='W7N6',mine='W6N6',room=Game.rooms[home];
  if(!Memory.seeded){
    Memory.seeded=true;
    const source=Game.rooms[mine].find(FIND_SOURCES)[0];
    for(const name of ['collector','producer'])Object.assign(Game.creeps[name].memory,{targetRoom:mine,sourceId:source.id,home});
    mem.colonies[home]={expansion:{reason:'ACTIVE',remotes:[{room:mine,sourceId:source.id,travel:30,carry:7,reserve:false,grossIncome:5,
      checked:0,delivered:1000,spawnEnergy:0,reason:'ACTIVE',deliverySample:{tick:1,from:-499,delivered:1000,rate:2},
      lastActivity:{vision:0,harvest:400,unloading:350,loadedTravel:180}}]}};
  }
  require('bot').loop();
  const buffer=room.find(FIND_STRUCTURES).find(s=>s.structureType===STRUCTURE_CONTAINER);
  const site=room.find(FIND_MY_CONSTRUCTION_SITES).some(s=>s.structureType===STRUCTURE_CONTAINER);
  for(const e of room.getEventLog())if(buffer && e.event===EVENT_TRANSFER && e.data.targetId===buffer.id &&
    (Game.getObjectById(e.objectId)?.memory?.role==='remoteHauler'))Memory.unloaded=(Memory.unloaded || 0)+e.data.amount;
  if(Game.time%10===0)console.log('OBS '+JSON.stringify({t:Game.time,generation,alerts:mem.alerts,site,
    buffer:buffer?.store.energy,unloaded:Memory.unloaded || 0,progress:room.controller.progress}));
};
