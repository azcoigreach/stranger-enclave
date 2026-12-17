'use strict';
const mature = require('planning.mature');
const layout = require('planning.layout');

/** @param {ColonySnapshot} colony @param {ColonyRecord} record @param {()=>boolean} allowed */
function build(colony, record, allowed) {
  const plan = record.mature;
  if (colony.controller.level < 6 || record.perimeterProposal || record.perimeter?.version !== 2 ||
      plan?.status !== 'RESERVED' || plan.policyKey !== mature.policyKey()) return false;
  const order = [STRUCTURE_EXTRACTOR, STRUCTURE_TERMINAL, STRUCTURE_LAB, STRUCTURE_FACTORY, STRUCTURE_OBSERVER, STRUCTURE_POWER_SPAWN];
  const existing = [...colony.structures, ...colony.sites];
  const input = (/** @type {BuildingPosition} */ p) => plan.labInputs?.findIndex(i => i.x === p.x && i.y === p.y) ?? -1;
  let blocked;
  for (const type of order) {
    const count = existing.filter(s => s.structureType === type && (!('my' in s) || s.my)).length;
    if (count >= (CONTROLLER_STRUCTURES[type][colony.controller.level] || 0)) continue;
    const slots = plan.buildings.filter(p => p.type === type);
    if (type === STRUCTURE_LAB) slots.sort((a,b) => (input(a)<0 ? 2 : input(a)) - (input(b)<0 ? 2 : input(b)));
    const slot = slots.find(p => !existing.some(s => s.structureType === type && s.pos.x === p.x && s.pos.y === p.y));
    if (!slot) continue;
    if (existing.some(s => s.pos.x===slot.x && s.pos.y===slot.y &&
        ('progress' in s || s.structureType!==STRUCTURE_RAMPART || !s.my))) {
      blocked ||= slot;
      continue;
    }
    const backlog = colony.sites.reduce((sum,s) => sum + s.progressTotal - s.progress, 0);
    if (require('industry.stock').spendable(record,colony.room) < backlog + CONSTRUCTION_COST[type]) {
      if (record.budget) record.industryProject = {type,requiredStorage:record.budget.reserveFloor + backlog + CONSTRUCTION_COST[type]};
      record.planning = 'INDUSTRY_WAIT_RESERVE_' + type;
      return true;
    }
    if (!allowed()) { record.planning = 'DEFERRED_CPU'; return true; }
    if (!mature.safePosition(slot, record.perimeter)) { record.planning = 'INDUSTRY_INVALID_RESERVATION_' + type; return true; }
    const result = colony.room.createConstructionSite(slot.x, slot.y, type);
    if (result === OK) layout.rememberSite(record, slot);
    record.planning = result === OK ? 'PLACED_RESERVED_' + type : 'INDUSTRY_SITE_FAILED_' + type + '_' + result;
    return true;
  }
  if (blocked) record.planning = `INDUSTRY_BLOCKED_${blocked.type}_${blocked.x}_${blocked.y}`;
  return !!blocked;
}
module.exports = {build};
