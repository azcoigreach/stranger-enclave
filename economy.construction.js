'use strict';
const config = require('core.config');

/** RCL 3's extension allowance gives a one-spawn room 800 energy before the
 * longer storage project. Read usable capacity so inactive extensions do not count.
 * @param {ColonySnapshot} colony */
function structureOrder(colony) {
  const baseline = SPAWN_ENERGY_CAPACITY + CONTROLLER_STRUCTURES[STRUCTURE_EXTENSION][3] * EXTENSION_ENERGY_CAPACITY[4];
  return colony.room.energyCapacityAvailable < baseline
    ? [STRUCTURE_SPAWN, STRUCTURE_TOWER, STRUCTURE_EXTENSION, STRUCTURE_STORAGE]
    : [STRUCTURE_SPAWN, STRUCTURE_TOWER, STRUCTURE_STORAGE, STRUCTURE_EXTENSION];
}

/** Colony snapshots supply workers in stable name order. The first worker protects
 * controller progress while the others finish essential buildings. Ordinary sites
 * still use one builder, and a downgrade emergency releases everyone to upgrade.
 * @param {ColonySnapshot} colony */
function assignment(colony) {
  // Evacuation replaces the roster before workers run. Never reuse a
  // pre-evacuation assignment after that transition.
  if(colony.construction?.roster===colony.workers)return colony.construction.plan;
  const plan=allocate(colony);
  if(require('colony.snapshot').active())colony.construction={roster:colony.workers,plan};
  return plan;
}
/** @param {ColonySnapshot} colony */
function allocate(colony) {
  const workers = colony.workers.filter(c => !c.spawning && c.memory.role === 'bootstrap');
  const order = structureOrder(colony);
  const focused = colony.controller.level >= 3 && colony.sites.some(s => order.some(t => t === s.structureType));
  const urgent = colony.controller.ticksToDowngrade < config.downgradeUrgency;
  /** @type {Set<string>} */
  const builders = new Set();
  if (colony.sites.length && !urgent) {
    const firstBuilder = focused && workers.length > 1 ? 1 : Math.max(0, workers.length - 1);
    for (const worker of workers.slice(firstBuilder)) builders.add(worker.name);
  }
  return {workers, builders, urgent, focused: focused && !urgent, order};
}

module.exports = {structureOrder, assignment};
