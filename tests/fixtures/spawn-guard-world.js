'use strict';

module.exports.loop = function () {
  const guard = Game.creeps.guard;
  const room = guard.room;
  const memory = require('core.memory').initialize();
  memory.claimMission = {home: guard.memory.home, target: room.name, phase: 'support'};
  guard.memory.targetRoom = room.name;
  require('territory.intel').observe(room, memory);
  require('defense.guard').run(guard, memory);
  const scout = room.find(FIND_HOSTILE_CREEPS)[0];
  const site = room.find(FIND_MY_CONSTRUCTION_SITES)[0];
  const range = site && guard.pos.getRangeTo(site);
  const proof = Memory.proof || (Memory.proof = {});
  if (Game.time === 2) proof.movedOnSight = !guard.pos.isEqualTo(38, 34);
  if (scout && scout.hits < scout.hitsMax && proof.firstHitRange === undefined) {
    proof.firstHitRange = scout.pos.getRangeTo(37, 33);
  }
  if (!scout && !proof.clearTick) proof.clearTick = Game.time;
  console.log('OBS ' + JSON.stringify({
    t: Game.time, guard: guard.pos, scout: scout?.pos, hits: scout?.hits,
    progress: site?.progress, range, proof,
  }));
};
