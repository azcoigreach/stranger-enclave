'use strict';

const config = require('core.config');
const mature = require('planning.mature');

const queuedPlacement = new Set([
  'DEFERRED_CPU', 'REBUILD_DEFERRED_CPU', 'SEARCHING_FOR_ACCESSIBLE_PLACEMENT',
  'PERIMETER_SEARCH', 'PERIMETER_PLANNER_BUSY',
]);

/** Report current work across all owned colonies, including work between planner slots.
 * @param {ColonySnapshot} colony @param {ColonyRecord} record */
function colonyHold(colony, record) {
  if (colony.hostiles.length) return 'DEFENSE';
  const staffing = record.staffing;
  const missingSourceCrew = staffing && (staffing.requiredMinerWork > 0 && staffing.minerWork === 0 ||
    staffing.requiredHaulCarry > 0 && staffing.haulCarry === 0);
  if (missingSourceCrew || !colony.spawns.length || colony.controller.ticksToDowngrade < config.downgradeUrgency ||
      colony.workers.filter(c => !c.spawning && c.memory.role === 'bootstrap').length < 2 ||
      (colony.room.storage?.my && record.budget?.reason === 'RESERVE_RECOVERY')) return 'RECOVERY';

  const validated = record.mature?.status === 'RESERVED' && record.mature.policyKey === mature.policyKey();
  const reviewing = record.perimeterProposal?.status === 'MIGRATION_REVIEW' && validated;
  if (record.perimeterMigration && record.perimeterMigration.phase !== 'COMPLETE' ||
      queuedPlacement.has(record.planning || '') ||
      (record.perimeter?.version === 2 && !validated) ||
      (colony.controller.level >= 4 && colony.room.storage && record.perimeter?.version !== 2 && !reviewing)) {
    return 'PLANNING';
  }
}

/** @param {BotMemory} memory @param {ColonySnapshot[]} colonies */
function attempt(memory, colonies) {
  if (typeof Game.cpu.generatePixel !== 'function') return 'UNSUPPORTED';
  if (Game.cpu.bucket !== 10000) return 'REFILLING';
  if (!colonies.length) return 'RECOVERY';
  if (Object.values(memory.defense?.rooms || {}).some(incident => incident.mode !== 'clear')) return 'DEFENSE';
  for (const colony of colonies) {
    const reason = colonyHold(colony, memory.colonies[colony.room.name]);
    if (reason) return reason + ':' + colony.room.name;
  }

  // A skipped tick can hide a CPU overrun. Wait until it ages out of the window.
  const samples = memory.samples;
  if (samples.length !== config.cpuSampleWindow ||
      !samples.every((sample, i) => sample.tick === Game.time - samples.length + 1 + i)) return 'WAIT_CPU_HISTORY';
  const ceiling = Game.cpu.limit * config.pixelCpuFraction;
  if (samples.reduce((sum, s) => sum + s.cpu, 0) > ceiling * samples.length) return 'AVERAGE_CPU';
  if (Game.cpu.getUsed() > ceiling) return 'CURRENT_CPU';
  const result = Game.cpu.generatePixel();
  return result === OK ? 'GENERATED' : 'API_RESULT_' + result;
}

/** Called once after reporting. An absent setting is off, including legacy Memory.
 * @param {BotMemory} memory @param {ColonySnapshot[]} colonies */
function run(memory, colonies) {
  const pixels = memory.pixels;
  if (pixels?.lastGenerated !== undefined && pixels.refilledAt === undefined && Game.time > pixels.lastGenerated) {
    pixels.lowestBucket = Math.min(pixels.lowestBucket ?? 10000, Game.cpu.bucket);
    if (Game.cpu.bucket === 10000) pixels.refilledAt = Game.time;
  }
  if (pixels?.enabled !== true && pixels?.enabled !== 'once') return;
  pixels.reason = attempt(memory, colonies);
  if (pixels.reason !== 'GENERATED') return;
  pixels.generated = (pixels.generated || 0) + 1;
  pixels.lastGenerated = Game.time;
  delete pixels.refilledAt;
  delete pixels.lowestBucket;
  if (pixels.enabled === 'once') pixels.enabled = false;
}

module.exports = {run};
