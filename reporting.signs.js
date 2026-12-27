'use strict';

const config = require('core.config');
const stations = require('economy.stations');
const yielding = require('movement.yield');

/** The completed sample must belong to a continuous run with the same target.
 * @param {ColonyRecord | RemoteOperation} record @param {string} key */
function track(record, key) {
  const old = record.signTarget;
  if (!old || old.key !== key || old.tick < Game.time - 1) {
    record.signTarget = { key, since: Game.time, tick: Game.time };
  } else old.tick = Game.time;
}

/** @param {ColonySnapshot} colony @param {ColonyRecord} record */
function observe(colony, record) {
  const plan = colony.demand;
  if (plan?.specialized && record.economy?.lastTick === Game.time) {
    track(record, plan.sources.filter(s => s.reachable).map(s => s.id + ':' + s.income).sort().join(','));
  } else delete record.signTarget;
}

/** @param {Creep} c @param {BodyPartConstant} part */
function capable(c, part) {
  return !c.spawning && !c.memory.evacuation && c.getActiveBodyparts(MOVE) > 0 && c.getActiveBodyparts(part) > 0;
}

/** @param {ColonySnapshot} colony @param {ColonyRecord} record */
function colonyText(colony, record) {
  const plan = colony.demand;
  const crew = colony.workers.filter(c => c.memory.role === 'bootstrap' && capable(c, WORK) && capable(c, CARRY));
  let health = '⚪', quota = '◇';
  if (!colony.spawns.length || !crew.length || colony.controller.ticksToDowngrade < config.downgradeUrgency) health = '🔴';
  else if (plan) health = crew.length < 2 ? '🟡' : '🟢';

  if (plan?.specialized) {
    const sources = plan.sources.filter(s => s.reachable);
    const covered = sources.length > 0 && sources.every(source =>
      colony.workers.some(c => c.memory.role === 'miner' && c.memory.sourceId === source.id && capable(c, WORK)) &&
      colony.workers.some(c => c.memory.role === 'hauler' && c.memory.sourceId === source.id && capable(c, CARRY)));
    if (health === '🟢' && !covered) health = '🟡';
    const economy = record.economy, window = economy?.lastWindow;
    const target = record.signTarget;
    if (sources.length && economy && window?.ticks === ENERGY_REGEN_TIME && target?.tick === Game.time &&
        target.since <= Game.time - economy.ticks - window.ticks + 1) {
      quota = sources.every(s => (window.bySource[s.id] || 0) >= s.income * window.ticks) ? '🔷' : '🔶';
    }
  } else if (plan && record.desired) {
    quota = crew.length >= record.desired ? '🔷' : '🔶';
  }
  return 'Colony of the Stranger Enclave | ' + health + ' ' + quota;
}

/** Called after worker and controller traffic intents. Only successful upgraders
 * from this tick can sign. Permit two approach steps, then return to station.
 * @param {ColonySnapshot} colony @param {ColonyRecord} record */
function owned(colony, record) {
  observe(colony, record);
  const candidates = colony.upgraders;
  if (!candidates?.length || !colony.controller.my) return;
  const free = candidates.filter(c => !yielding.held(c) && !c.memory.evacuation);
  const adjacent = free.find(c => c.pos.inRangeTo(colony.controller, 1));
  const approach = Game.time % require('core.config').intervals.signApproach < 2 && !colony.hostiles.length &&
    colony.controller.ticksToDowngrade >= config.downgradeUrgency;
  if (!adjacent && !approach) return;
  const text = colonyText(colony, record);
  if (colony.controller.sign?.text === text) return;
  if (adjacent) {
    adjacent.signController(colony.controller, text);
    return;
  }
  const nearby = free.filter(c => !c.fatigue && (c.memory.yieldUntil ?? -1) < Game.time &&
    c.pos.inRangeTo(colony.controller, 3));
  nearby.sort((a,b) => a.pos.getRangeTo(colony.controller) - b.pos.getRangeTo(colony.controller));
  for (const creep of nearby) {
    const path = creep.pos.findPathTo(colony.controller.pos, {
      range: 1, maxRooms: 1, maxOps: 100, ignoreCreeps: false,
      costCallback(room, matrix) {
        stations.blockStations(colony, matrix);
        for (const p of stations.layout(colony).lanes) matrix.set(p.x, p.y, 255);
        return matrix;
      },
    });
    const end = path[path.length - 1];
    if (end && path.length <= 2 && colony.controller.pos.getRangeTo(end.x, end.y) === 1 &&
        creep.moveByPath(path) === OK) {
      creep.memory.moveGoal = {x:end.x, y:end.y, roomName:colony.room.name, range:0, tick:Game.time};
      yielding.hold(creep);
      return;
    }
  }
}

/** @param {Creep} reserver @param {StructureController} controller @param {RemoteOperation[]} ops */
function remote(reserver, controller, ops) {
  const room = controller.pos.roomName;
  const active = ops.filter(op => op.room === room && op.reason === 'ACTIVE' && !op.retiring);
  const crew = Object.values(Game.creeps).filter(c => c.memory.home === reserver.memory.home && c.memory.targetRoom === room);
  let covered = 0, present = false, measured = true, met = true;
  for (const op of active) {
    const assigned = crew.filter(c => c.memory.sourceId === op.sourceId);
    const miner = assigned.some(c => c.memory.role === 'remoteMiner' && capable(c, WORK));
    const hauler = assigned.some(c => c.memory.role === 'remoteHauler' && capable(c, CARRY));
    if (miner && hauler) covered++;
    if (miner || hauler) present = true;
    const sample = op.deliverySample, target = op.signTarget;
    if (!op.grossIncome || !sample || sample.rate < 0 || target?.tick !== Game.time ||
        sample.from === undefined || target.since > sample.from) measured = false;
    else if (sample.rate < op.grossIncome) met = false;
  }
  const health = !active.length ? '⚪' : !present ? '🔴' : covered < active.length ? '🟡' : '🟢';
  const quota = !active.length || !measured ? '◇' : met ? '🔷' : '🔶';
  const text = 'Mining grounds of the Stranger Enclave | ' + health + ' ' + quota;
  if (controller.sign?.text !== text) reserver.signController(controller, text);
}

module.exports = { owned, remote, observe, colonyText, track };
