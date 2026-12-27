'use strict';
module.exports.loop = function () {
  require('bot').loop();
  const hauler = Game.creeps.haul, room = hauler.room;
  const source = room.find(FIND_SOURCES)[0];
  const backlog = room.find(FIND_DROPPED_RESOURCES).find(drop => drop.pos.x === source.pos.x-1 && drop.pos.y === source.pos.y);
  console.log('OBS ' + JSON.stringify({t:Game.time, cargo:hauler.store.energy, task:hauler.memory.task,
    backlog:backlog?.amount || 0, x:hauler.pos.x, y:hauler.pos.y}));
};
