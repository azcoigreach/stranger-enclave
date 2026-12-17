'use strict';
module.exports.loop = function () {
  const home = Game.rooms.W7N6, remote = Game.rooms.W6N6;
  if (!Memory.seeded) {
    const memory = require('core.memory').initialize();
    const source = remote.find(FIND_SOURCES)[0];
    memory.colonies[home.name] = {expansion:{reason:'ACTIVE', remotes:[{
      room:remote.name, sourceId:source.id, checked:-100, reason:'ACTIVE', travel:25,
      carry:4, delivered:0, spawnEnergy:0,
    }]}};
    for (const creep of Object.values(Game.creeps).filter(c => c.room === remote))
      Object.assign(creep.memory, {home:home.name, targetRoom:remote.name, sourceId:source.id});
    Memory.seeded = true;
  }
  require('bot').loop();
  if (Game.time < 6 || Game.time % 10 === 0) console.log('OBS ' + JSON.stringify({
    t:Game.time, colony:home.controller.sign, mining:remote?.controller.sign,
    reservation:remote?.controller.reservation, alerts:Memory.enclave.alerts,
  }));
};
