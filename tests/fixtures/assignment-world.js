'use strict';
let cold = true;
module.exports.loop = function () {
  const cpu = require('core.cpu'), probe = cpu.probe;
  let searches = 0, gatherProbes = 0;
  cpu.probe = function (kind, caller, ...args) {
    if (kind === 'reach' && caller === 'worker.reachable') {
      searches++;
      if (args[2] && !args[2].memory.working) gatherProbes++;
    }
    return probe(kind, caller, ...args);
  };
  try { require('bot').loop(); } finally { cpu.probe = probe; }
  const room = Game.spawns.Home.room;
  const tasks = typeof assignmentReport === 'function' ? assignmentReport() : undefined;
  console.log('OBS ' + JSON.stringify({t:Game.time, cold, searches, gatherProbes, tasks,
    alerts:Object.keys(Memory.enclave.alerts), spawnEnergy:room.energyAvailable,
    delivered:room.getEventLog().filter(e=>e.event===EVENT_TRANSFER && e.data.targetId===Game.spawns.Home.id)
      .reduce((n,e)=>n+e.data.amount,0),
    stock:room.find(FIND_STRUCTURES).filter(s=>s.structureType===STRUCTURE_CONTAINER)
      .reduce((n,c)=>n+c.store.energy,0),
    carried:Object.values(Game.creeps).map(c=>c.store.energy)}));
  cold = false;
};
