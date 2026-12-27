'use strict';
let generation;
module.exports.loop=function(){
  if(!generation)generation=Memory.generations=(Memory.generations || 0)+1;
  const memory=require('core.memory').initialize(),room=Game.rooms.W7N6;
  const record=memory.colonies[room.name] ||= {budget:{reserveFloor:100000},industry:{stock:{},demand:{},transit:{}}};
  const result=Memory.result ||= {},courier=Game.creeps['last-courier'];
  if(courier?.ticksToLive===1){
    const job={from:room.storage.id,to:room.terminal.id,resource:RESOURCE_ENERGY,amount:900};
    record.industry.haul=job;
    courier.memory.industryJob={...job,amount:350};
    result.transfer=courier.transfer(room.terminal,RESOURCE_ENERGY);
  }
  if(!courier && result.checked===undefined){
    result.checked=Game.time;result.terminal=room.terminal.store.energy;
    result.cash=require('economy.investment').startupCash(room,record);
    require('industry.local').run(require('colony.snapshot').create(room),record,memory,new Set());
    result.remaining=record.industry.haul?.amount;result.target=record.industry.haul?.targetEnergy;
  }
  console.log('OBS '+JSON.stringify({t:Game.time,generation,result}));
};
