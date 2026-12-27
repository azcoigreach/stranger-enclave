'use strict';

module.exports.loop = function () {
  const memory = require('core.memory').initialize();
  const unit = Game.creeps.defender;
  const room = Game.rooms[unit?.memory.defenseRoom] || Object.values(Game.rooms).find(r=>r.name!==memory.home);
  const colonies = Object.values(Game.rooms).filter(r=>r.controller?.my)
    .map(r=>require('colony.snapshot').create(r));
  for (const colony of colonies) require('territory.intel').observe(colony.room, memory);
  if (Game.time === 1) unit.memory.defenseRoom = room.name;
  require('defense.dispatch').update(colonies, memory);
  if (unit) require('defense.roles').run(unit, memory);
  const enemy = room.find(FIND_HOSTILE_CREEPS)[0];
  const proof = Memory.proof || (Memory.proof = {});
  const range = enemy && unit && unit.pos.getRangeTo(enemy);
  const weapon = unit?.getActiveBodyparts(RANGED_ATTACK);
  if (enemy && !enemy.pos.isEqualTo(19, 23)) proof.pursued = true;
  if (range > 1 && !proof.escaped) proof.escaped = Game.time;
  if (unit && unit.hits === unit.hitsMax && weapon && !proof.recovered) proof.recovered = Game.time;
  if (proof.recovered && enemy && enemy.hits < proof.previousHits && !proof.reengaged) proof.reengaged = Game.time;
  proof.previousHits = enemy?.hits;
  console.log('OBS ' + JSON.stringify({t:Game.time, hits:unit?.hits, range, weapon, task:unit?.memory.task, proof}));
};
