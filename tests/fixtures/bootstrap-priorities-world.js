'use strict';
module.exports.loop = function () {
  const room = Object.values(Game.rooms).find(r => r.controller && r.controller.my);
  if (!Memory.seeded) {
    const sources = room.find(FIND_SOURCES).sort((a, b) => a.pos.x - b.pos.x);
    for (const creep of Object.values(Game.creeps)) {
      const match = /^(?:haul|miner)([01])/.exec(creep.name);
      if (match) creep.memory.sourceId = sources[Number(match[1])].id;
    }
    Memory.seeded = true;
  }
  require('bot').loop();
  if (Game.time % 25 !== 0) return;
  const owned = room.find(FIND_MY_STRUCTURES);
  const towers = owned.filter(s => s.structureType === STRUCTURE_TOWER);
  console.log('OBS ' + JSON.stringify({t:Game.time, progress:room.controller.progress,
    capacity:room.energyCapacityAvailable, extensions:owned.filter(s => s.structureType === STRUCTURE_EXTENSION).length,
    storage:!!room.storage, towers:towers.map(s => s.store.energy),
    sites:room.find(FIND_MY_CONSTRUCTION_SITES).map(s => [s.structureType, s.progress]),
    dropped:room.find(FIND_DROPPED_RESOURCES).reduce((n, r) => n + r.amount, 0),
    alerts:Memory.enclave.alerts}));
};
