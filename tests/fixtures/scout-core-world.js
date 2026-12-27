'use strict';

module.exports.loop = function () {
  const scout = Game.creeps.survey;
  const target = 'W6N6';
  if (!Memory.seeded) {
    const memory = require('core.memory').initialize();
    memory.intel[target] = {
      kind: 'controller', lastSeen: -2500, npc: true, unsafeUntil: -1000,
      reservation: 'Invader', reservationUntil: -1100, exits: [scout.room.name],
      outpost: {kind: 'stronghold', lairs: [], sites: []},
    };
    Memory.seeded = true;
  }
  require('bot').loop();
  const info = Memory.enclave.intel[target];
  console.log('OBS ' + JSON.stringify({
    t: Game.time, pos: scout.pos, task: scout.memory.task, lastSeen: info.lastSeen,
    npc: info.npc, sources: info.sources?.length, alerts: Memory.enclave.alerts,
  }));
};
