'use strict';
const cpu=require('core.cpu');

const construction = require('economy.construction');
const config = require('core.config');
const travel = require('economy.travel');
const movement = require('movement.local');
const demand = require('economy.demand');
const miner = require('economy.miner');
const hauler = require('economy.hauler');
const stations = require('economy.stations');
const mining = require('economy.mining');
const engineer = require('economy.engineer');
const links = require('economy.links');
const yielding = require('movement.yield');

/** Issue one work/carry intent and, if needed, one movement intent.
 * @param {Creep} creep @param {{pos: RoomPosition}} target @param {number} range
 * @param {string} task @param {() => number} action @param {BlockBounds} block
 */
function perform(creep, target, range, task, action, block) {
  creep.memory.task = task;
  const result = action();
  creep.memory.lastAction = result;
  if (result === ERR_NOT_IN_RANGE) movement.move(creep, target.pos, range, block);
}

/** Returns a reachable target, ignoring temporary creep congestion.
 * @template {{pos: RoomPosition}} T @param {Creep} creep @param {T[]} targets @param {number} range
 * @param {(a:T,b:T)=>number} [compare]
 * @param {(target:T)=>boolean} [verified] Reuse only after applying current priorities.
 * @returns {T | null}
 */
function reachable(creep, targets, range, compare, verified) {
  const ordered = targets.slice().sort((a, b) => (compare && compare(a, b)) || creep.pos.getRangeTo(a) - creep.pos.getRangeTo(b));
  for (const target of ordered) {
    if (creep.pos.inRangeTo(target, range)) return target;
    if (verified?.(target)) {
      cpu.hit('reach','worker.reachable',creep);
      return target;
    }
    const path = cpu.probe('reach','worker.reachable',
      ()=>creep.pos.findPathTo(target.pos, { range, maxRooms: 1, ignoreCreeps: true, maxOps: 1500 }),
      ()=>[cpu.point(creep.pos),cpu.point(target.pos),range].join('/'),creep,
      steps=>!steps.length || target.pos.getRangeTo(steps[steps.length-1].x,steps[steps.length-1].y)>range);
    const end = path[path.length - 1];
    if (end && Math.max(Math.abs(end.x - target.pos.x), Math.abs(end.y - target.pos.y)) <= range) return target;
  }
  return null;
}

/** Prefer a retained trip inside one live priority class. For pickup and
 * refill trips, route failure and the stall lease bound reuse.
 * @template {{id:string, pos:RoomPosition}} T
 * @param {WorkerTurn} work @param {Creep} creep @param {T[]} targets @param {string} task */
function resourceTarget(work, creep, targets, task) {
  const job = work.assignments?.current(creep.name);
  const live = targets.filter(t => !travel.blocked(creep,work,t.id));
  if (job?.type === task) {
    const saved = live.find(t => t.id === job.target);
    if (saved) return saved;
  }
  return reachable(creep,live,1);
}

/** @typedef {Tombstone | Ruin | StructureContainer | StructureStorage} EnergyStore */

/** Bootstrap workers keep their withdrawal target until the trip ends.
 * Reservations for accepted intents stay in the shared tick-local pickup map.
 * @param {Creep} creep @param {ColonySnapshot} colony @param {BlockBounds} block
 * @param {Map<string,number>} deliveries @param {WorkerTurn} work */
function gather(creep, colony, block, deliveries, work) {
  const assignments = travel.coordinator(work);
  const drop = resourceTarget(work, creep, colony.room.find(FIND_DROPPED_RESOURCES).filter(r =>
    r.resourceType === RESOURCE_ENERGY && r.amount >= 20), 'PICKUP');
  if (drop) {
    return travel.perform(work, creep, drop, 1, 'PICKUP', () => creep.pickup(drop), block);
  }

  /** @type {AssignmentPolicy<EnergyStore>} */
  const withdrawal = {
    type:'WITHDRAW', priority:0, demand:creep.store.getFreeCapacity(RESOURCE_ENERGY),
    capacity(target) {
      if (target.pos.roomName !== creep.room.name ||
          ('structureType' in target && target.structureType === STRUCTURE_STORAGE && !target.my)) return 0;
      return target.store.getUsedCapacity(RESOURCE_ENERGY) - (deliveries.get('pickup:' + target.id) || 0);
    },
    select(available) {
      const stores = [
        ...colony.room.find(FIND_TOMBSTONES), ...colony.room.find(FIND_RUINS),
        ...colony.structures.filter(/** @returns {s is StructureStorage|StructureContainer} */ s =>
          s.structureType === STRUCTURE_CONTAINER || s.structureType === STRUCTURE_STORAGE && s.my),
      ];
      return reachable(creep, stores.filter(s => available(s) > 0), 1);
    },
    remaining: target => creep.pos.getRangeTo(target),
    execute(target, amount) {
      creep.memory.task = 'WITHDRAW';
      const result = creep.memory.lastAction = creep.withdraw(target, RESOURCE_ENERGY, amount);
      if (result === OK) {
        const key = 'pickup:' + target.id;
        deliveries.set(key, (deliveries.get(key) || 0) + amount);
        return 'COMPLETE';
      }
      if (result !== ERR_NOT_IN_RANGE) return 'REJECTED';
      return movement.move(creep, target.pos, 1, block) === ERR_NO_PATH ? 'BLOCKED' : 'TRAVEL';
    },
  };
  if (assignments.run(creep, withdrawal)) return;

  const assignment = mining.assign(colony).get(creep.name);
  if (!assignment) {
    creep.memory.task = 'NO_REACHABLE_ENERGY';
    if (creep.store.getUsedCapacity(RESOURCE_ENERGY) > 0) creep.memory.working = true;
    delete creep.memory.sourceId;
    delete creep.memory.miningSpot;
    return;
  }
  creep.memory.task = 'HARVEST';
  creep.memory.lastAction = creep.harvest(assignment.source);
  if (creep.memory.lastAction === ERR_NOT_IN_RANGE) {
    const target = colony.room.getPositionAt(assignment.pos.x, assignment.pos.y);
    if (target) movement.move(creep, target, 0, block);
  }
}

/** Bootstrap coordinator owns each worker's final intents and CreepMemory fields.
 * Runs every tick even at low bucket. No inter-room travel or military behavior yet.
 * @param {Creep} creep @param {ColonySnapshot} colony @param {BlockBounds} block
 * @param {Map<string, number>} deliveries Tick-local reservations, shared by the colony.
 * @param {WorkerTurn} [work]
 */
function run(creep, colony, block, deliveries, work = {}) {
  const assignments = work.assignments;
  if (assignments?.taken(creep.name)) return;
  if (!colony.miningPrepared) mining.prepare(colony,undefined,assignments);
  if (yielding.held(creep) || creep.spawning || deliveries.has(`traffic:${creep.id}`)) {
    assignments?.interrupt(creep.name);
    return;
  }
  if (creep.room.name !== creep.memory.home) { creep.memory.task = 'OUTSIDE_HOME'; return; }
  if (creep.memory.role === 'miner') return miner.run(creep, colony, block, work);
  if (creep.memory.role === 'hauler' || creep.memory.role === 'distributor') return hauler.run(creep, colony, block, deliveries, work);
  if (creep.memory.role === 'engineer') return engineer.run(creep,colony,block,deliveries,work);
  const {workers: generalists, builders, focused, urgent, order} = construction.assignment(colony);
  const developed = demand.specialized(colony);
  const fed = colony.workers.some(c => !c.spawning && c.memory.role === 'miner') &&
    colony.workers.some(c => !c.spawning && c.memory.role === 'hauler' && (!colony.hostiles.length || demand.canCarry(c)));
  if (creep.store.getUsedCapacity(RESOURCE_ENERGY) === 0) creep.memory.working = false;
  else if (creep.store.getFreeCapacity(RESOURCE_ENERGY) === 0) creep.memory.working = true;
  if (fed && creep.store.getUsedCapacity(RESOURCE_ENERGY) > 0) creep.memory.working = true;
  const job = assignments?.current(creep.name);
  const builder = fed && builders.has(creep.name);
  const rank = (/** @type {ConstructionSite} */ site) => {
    const index = order.findIndex(type => type === site.structureType);
    return index < 0 ? order.length : index;
  };
  const buildSite = () => {
    const {buildProof, task, motion, lastMove, moveGoal} = creep.memory;
    const saved = job?.type === 'BUILD' ? job.target : undefined;
    const sites = colony.sites.filter(site => !travel.blocked(creep,work,site.id));
    const site = reachable(creep, sites, 3, (a,b) =>
      (focused ? rank(a) - rank(b) : 0) ||
      Number(b.id === saved) - Number(a.id === saved) ||
      (focused ? (b.progress || 0) - (a.progress || 0) : 0), candidate => {
        // Skip only the static reachability probe. Movement still owns traffic and safety.
        const p = candidate.pos;
        return !!buildProof && buildProof.id === candidate.id &&
          Game.time >= buildProof.tick && Game.time - buildProof.tick < config.intervals.buildProof &&
          task === 'BUILD' && lastMove === OK && motion?.tick === Game.time - 1 &&
          moveGoal?.tick === motion.tick && moveGoal.roomName === p.roomName &&
          moveGoal.x === p.x && moveGoal.y === p.y &&
          creep.pos.getRangeTo(p) < Math.max(Math.abs(p.x-motion.x), Math.abs(p.y-motion.y));
      });
    if (!site || creep.pos.inRangeTo(site, 3)) delete creep.memory.buildProof;
    else if (!buildProof || site.id !== buildProof.id || Game.time-buildProof.tick >= config.intervals.buildProof)
      creep.memory.buildProof = {id:site.id,tick:Game.time};
    return site;
  };
  const upgrade = () => {
    const result = creep.upgradeController(colony.controller);
    if (result === OK && creep.pos.inRangeTo(colony.controller, 3)) (colony.upgraders ??= []).push(creep);
    return result;
  };
  const station = fed && !builder ? stations.forWorker(creep, colony) : null;
  const funded = builder || creep === generalists[0] || urgent ||
    !demand.recovering(colony);
  const link=fed && funded ? links.network(colony).controller : undefined;
  const receiver=link && !travel.blocked(creep,work,link.id) ? link : undefined;
  const seekingLink=!creep.memory.working && receiver && receiver.store.getUsedCapacity(RESOURCE_ENERGY)>(deliveries.get(`pickup:${receiver.id}`)||0);
  const buffer=!creep.memory.working && fed && !colony.room.storage ? resourceTarget(work,creep,colony.structures.filter(s=>
    s.structureType===STRUCTURE_CONTAINER && creep.pos.inRangeTo(s,3) &&
    s.store.energy>(deliveries.get('pickup:'+s.id)||0)),'BUFFER_WITHDRAW') : undefined;
  if (station && !seekingLink && !buffer && !(creep.memory.yieldUntil && creep.memory.yieldUntil>=Game.time && creep.pos.inRangeTo(colony.controller,3)) && !creep.pos.inRangeTo(station, 0)) {
    assignments?.skip(creep.name);
    creep.memory.task = 'MOVE_UPGRADE_STATION';
    movement.move(creep, station, 0, block);
    if (creep.memory.working && creep.pos.inRangeTo(colony.controller, 3)) {
      creep.memory.lastAction = upgrade();
    }
    return;
  }
  if (!creep.memory.working) {
    if (!fed) return gather(creep, colony, block, deliveries, work);
    if (receiver && (!builder || creep.pos.inRangeTo(receiver, 1))) {
      const reserved=deliveries.get(`pickup:${receiver.id}`)||0;
      const amount=Math.min(creep.store.getFreeCapacity(RESOURCE_ENERGY),receiver.store.getUsedCapacity(RESOURCE_ENERGY)-reserved);
      if(amount>0) {deliveries.set(`pickup:${receiver.id}`,reserved+amount);
        return travel.perform(work,creep,receiver,1,'LINK_WITHDRAW',()=>creep.withdraw(receiver,RESOURCE_ENERGY,amount),block);}
    }
    if(!colony.room.storage && buffer?.structureType===STRUCTURE_CONTAINER){
      const key='pickup:'+buffer.id;
      const amount=Math.min(creep.store.getFreeCapacity(RESOURCE_ENERGY),buffer.store.energy-(deliveries.get(key)||0));
      deliveries.set(key,(deliveries.get(key)||0)+amount);
      return travel.perform(work,creep,buffer,1,'BUFFER_WITHDRAW',()=>creep.withdraw(buffer,RESOURCE_ENERGY,amount),block);
    }
    const nearby = resourceTarget(work, creep, colony.room.find(FIND_DROPPED_RESOURCES).filter(r =>
      r.resourceType === RESOURCE_ENERGY && creep.pos.inRangeTo(r, 3)), 'PICKUP');
    if (nearby) return travel.perform(work, creep, nearby, 1, 'PICKUP', () => creep.pickup(nearby), block);
    const anchor = (builder && buildSite()) || colony.controller;
    assignments?.skip(creep.name);
    creep.memory.task = 'WAIT_HAUL_DELIVERY';
    if (!station) movement.move(creep, anchor.pos, 3, block);
    return;
  }

  const controller = colony.controller;
  if (controller.ticksToDowngrade < config.downgradeUrgency) {
    assignments?.skip(creep.name);
    return perform(creep, controller, 3, 'PREVENT_DOWNGRADE', upgrade, block);
  }
  // Established haulers own refilling. Consumers stay at work and spend partial loads.
  if (fed) {
    const site = builder ? buildSite() : null;
    if (site) return travel.perform(work, creep, site, 3, 'BUILD', () => creep.build(site), block);
    assignments?.skip(creep.name);
    return perform(creep, controller, 3, 'UPGRADE', upgrade, block);
  }
  if(colony.hostiles.length){
    const target=hauler.defenseSupplies(colony,deliveries).find(s=>reachable(creep,[s],1));
    if(target){
      assignments?.skip(creep.name);
      const incoming=deliveries.get(target.id)||0;
      const amount=Math.min(creep.store.getUsedCapacity(RESOURCE_ENERGY),target.store.getFreeCapacity(RESOURCE_ENERGY)-incoming);
      deliveries.set(target.id,incoming+amount);
      return perform(creep,target,1,target.structureType===STRUCTURE_TOWER?'REFILL_TOWER':'REFILL',
        ()=>creep.transfer(target,RESOURCE_ENERGY,amount),block);
    }
  }
  // Once a colony can support dedicated mining, reserve one consumer for progress
  // while other workers/haulers fund replacements. Recovery still has two generalists.
  if (developed && generalists.length >= 2 && generalists[0].name === creep.name) {
    assignments?.skip(creep.name);
    return perform(creep, controller, 3, 'UPGRADE', upgrade, block);
  }
  const recipients = colony.structures.filter(s =>
    (s.structureType === STRUCTURE_SPAWN || s.structureType === STRUCTURE_EXTENSION) && s.my &&
    s.store.getFreeCapacity(RESOURCE_ENERGY) > (deliveries.get(s.id) || 0));
  const recipient = resourceTarget(work, creep, recipients, 'REFILL');
  if (recipient && 'store' in recipient) {
    const amount = Math.min(creep.store.getUsedCapacity(RESOURCE_ENERGY),
      recipient.store.getFreeCapacity(RESOURCE_ENERGY) - (deliveries.get(recipient.id) || 0));
    deliveries.set(recipient.id, (deliveries.get(recipient.id) || 0) + amount);
    return travel.perform(work, creep, recipient, 1, 'REFILL', () => creep.transfer(recipient, RESOURCE_ENERGY, amount), block);
  }
  const tower = resourceTarget(work, creep, colony.structures.filter(s => s.structureType === STRUCTURE_TOWER && s.my &&
    s.store.getFreeCapacity(RESOURCE_ENERGY) > (deliveries.get(s.id) || 0)), 'REFILL_TOWER');
  if (tower && 'store' in tower) {
    const amount = Math.min(creep.store.getUsedCapacity(RESOURCE_ENERGY),
      tower.store.getFreeCapacity(RESOURCE_ENERGY) - (deliveries.get(tower.id) || 0));
    deliveries.set(tower.id, (deliveries.get(tower.id) || 0) + amount);
    return travel.perform(work, creep, tower, 1, 'REFILL_TOWER', () => creep.transfer(tower, RESOURCE_ENERGY, amount), block);
  }
  // One worker always upgrades after refilling so construction cannot starve progression.
  if (generalists[0]?.name !== creep.name) {
    const site = buildSite();
    if (site) return travel.perform(work, creep, site, 3, 'BUILD', () => creep.build(site), block);
  }
  assignments?.skip(creep.name);
  perform(creep, controller, 3, 'UPGRADE', upgrade, block);
}

module.exports = { run, reachable };
