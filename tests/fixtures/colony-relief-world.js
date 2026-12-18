'use strict';
module.exports.loop = function() {
  const memory=require('core.memory').initialize(), target='W6N6', home='W7N6';
  if (!Memory.seeded) {
    Memory.seeded=true;
    if(Game.creeps.receiver) Game.creeps.receiver.memory.home=target;
    memory.colonies[target]={layout:{version:1,buildings:[{type:'spawn',x:15,y:33}]}};
  }
  require('bot').loop();
  if('SCENARIO_VARIANT'!=='raid' && Game.time%10!==0) return;
  const room=Game.rooms[target], donor=Game.rooms[home], worker=Game.creeps[memory.colonies[target].relief?.worker];
  const atTerminal=s=>s.structureType===STRUCTURE_RAMPART && s.pos.isEqualTo(donor.terminal.pos);
  console.log('OBS '+JSON.stringify({t:Game.time,alerts:memory.alerts,planning:memory.colonies[target].planning,
    relief:worker && [worker.room.name,worker.memory.role,worker.memory.task],bank:donor.storage.store.energy,
    receiverEnergy:room.storage?.store.energy, floor:memory.colonies[home].budget?.reserveFloor,tower:room.find(FIND_MY_STRUCTURES).some(s=>s.structureType===STRUCTURE_TOWER),
    sites:room.find(FIND_MY_CONSTRUCTION_SITES).map(s=>[s.structureType,s.progress]),
    incident:memory.defense?.rooms[target]?.reason, receipts:memory.colonies[home].industry?.receipts,
    terminalHits:room.terminal?.hits, defenseFuel:room.find(FIND_MY_STRUCTURES).find(s=>s.structureType===STRUCTURE_TOWER)?.store.energy,
    raider:room.find(FIND_HOSTILE_CREEPS)[0]?.hits,
    cover:donor.find(FIND_MY_STRUCTURES).find(atTerminal)?.hits || 0}));
};
