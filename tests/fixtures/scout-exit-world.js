'use strict';

module.exports.loop = function () {
  const scout = Game.creeps.survey;
  if (!Memory.seeded) {
    const territory = require('territory.policy');
    const home = scout.memory.home;
    const blocked = {};
    for (const room of territory.rooms(territory.blockFor(home))) {
      if (room !== home && room !== scout.room.name) blocked[room] = Game.time + 500;
    }
    scout.memory.scoutBlocked = blocked;
    scout.memory.targetRoom = scout.room.name;
    scout.memory.scoutSince = Game.time;
    Memory.seeded = true;
  }
  require('bot').loop();
  const {targetRoom, task, moveReason, lastMove} = scout.memory;
  console.log('OBS ' + JSON.stringify({
    t: Game.time, pos: scout.pos, targetRoom, task, moveReason, lastMove,
    alerts: Memory.enclave.alerts,
  }));
};
