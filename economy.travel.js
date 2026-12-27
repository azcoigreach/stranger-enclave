'use strict';
const config = require('core.config');
const movement = require('movement.local');

/** @param {WorkerTurn} work */
function coordinator(work) {
  return work.assignments ||= require('core.assignments').create(
    Memory.enclave || require('core.memory').initialize(), work.evacuated);
}

/** Avoid an inaccessible destination on the next decision. Movement still
 * checks the live route on every trip. Fatigue and congestion are temporary.
 * @param {Creep} creep @param {WorkerTurn} work @param {string} id */
function blocked(creep, work, id) {
  const lost = creep.memory.inaccessible;
  return !!id && ((lost?.id === id && Game.time - lost.tick <= config.intervals.assignmentRetry) ||
    work.assignments?.stalled(creep.name) === id);
}

/** Keep the role's live priority and funding checks ahead of travel. These
 * jobs are nonexclusive destinations. The delivery map still owns quantities.
 * Skip allocation entirely for stationary actors unless closing a trip.
 * @template {{id:string,pos:RoomPosition}} T
 * @param {WorkerTurn} work @param {Creep} creep @param {T} target
 * @param {number} range @param {string} task @param {()=>number} action
 * @param {BlockBounds} block */
function perform(work, creep, target, range, task, action, block) {
  const execute = () => {
    creep.memory.task = task;
    const result = creep.memory.lastAction = action();
    if (result === OK) return 'COMPLETE';
    if (result !== ERR_NOT_IN_RANGE) return 'REJECTED';
    if (movement.move(creep, target.pos, range, block) === ERR_NO_PATH) {
      creep.memory.inaccessible = {id:target.id, tick:Game.time};
      return 'BLOCKED';
    }
    return 'TRAVEL';
  };
  if (!target.id || (!work.assignments?.current(creep.name) && creep.pos.inRangeTo(target, range))) {
    execute();
    return;
  }
  coordinator(work).run(creep, {
    type:task, shared:true, demand:1, priority:0,
    capacity: candidate => candidate.id === target.id ? 1 : 0,
    select: available => available(target) ? target : null,
    remaining: () => creep.pos.getRangeTo(target.pos),
    execute,
  });
}
module.exports = {coordinator, blocked, perform};
