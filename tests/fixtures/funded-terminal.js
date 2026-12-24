'use strict';
// Exercise the same stage, dispatch and courier functions as main, with a mine
// pledge inserted between terminal planning and the first physical pickup.
let generation;
module.exports.loop=function(){
  if(!generation)generation=Memory.generations=(Memory.generations || 0)+1;
  const m=require('core.memory').initialize(), local=require('industry.local'), terminal=require('industry.terminal');
  const rooms=['W7N6','W6N6'].map(n=>require('colony.snapshot').create(Game.rooms[n]));
  for(const c of rooms){
    const rec=m.colonies[c.room.name] ||= {budget:{reserveFloor:100000}};
    local.run(c,rec,m,new Set());
  }
  const [home,receiver]=rooms.map(c=>c.room),donor=m.colonies[home.name];
  const result=Memory.results ||= {},jobs=new Map();
  if('SCENARIO_VARIANT'==='partial' && Game.time===1){
    donor.industry.staging={destination:receiver.name,resource:RESOURCE_ENERGY,amount:871,energy:900};
    donor.industry.haul={from:home.storage.id,to:home.terminal.id,resource:RESOURCE_ENERGY,amount:50,targetEnergy:900};
    result.funded=900;donor.investment={remaining:2650};
  }
  terminal.run(rooms,m,jobs);
  if(result.funded===undefined && donor.industry.haul?.amount){
    result.funded=donor.industry.haul?.amount || 0;
    donor.investment={remaining:2650};
  }
  local.haul(rooms[0],donor,m,new Set(),jobs);
  if(donor.industry.shipment?.tick===Game.time){
    result.sends=(result.sends || 0)+1;
    result.payload=donor.industry.shipment.amount;result.fee=donor.industry.shipment.fee;
  }
  result.arrived=receiver.terminal.store.energy || 0;
  result.storage=home.storage.store.energy;result.terminal=home.terminal.store.energy || 0;
  result.crewCash=donor.investment?.remaining;
  console.log('OBS '+JSON.stringify({t:Game.time,generation,result,bucket:Game.cpu.bucket}));
};
