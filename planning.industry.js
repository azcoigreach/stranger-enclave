'use strict';
const mature = require('planning.mature');
const layout = require('planning.layout');

/** @param {ColonySnapshot} colony @param {ColonyRecord} record @param {()=>boolean} allowed */
function build(colony, record, allowed) {
  const plan = record.mature;
  if (colony.controller.level < 6 || record.perimeterProposal || record.perimeter?.version !== 2 ||
      plan?.status !== 'RESERVED' || plan.policyKey !== mature.policyKey()) return false;
  const order = require('economy.funding').industryTypes;
  const existing = [...colony.structures, ...colony.sites];
  const input = (/** @type {BuildingPosition} */ p) => plan.labInputs?.findIndex(i => i.x === p.x && i.y === p.y) ?? -1;
  let blocked;
  for (const type of order) {
    const count = existing.filter(s => s.structureType === type && (!('my' in s) || s.my)).length;
    if (count >= (CONTROLLER_STRUCTURES[type][colony.controller.level] || 0)) continue;
    const slots = plan.buildings.filter(p => p.type === type);
    if (type === STRUCTURE_LAB) slots.sort((a,b) => (input(a)<0 ? 2 : input(a)) - (input(b)<0 ? 2 : input(b)));
    const missing = slots.filter(p => !existing.some(s => s.structureType===type && s.pos.x===p.x && s.pos.y===p.y));
    // Keep the two input positions mandatory. Once they exist, any reachable reserved output works.
    const nextInput = type===STRUCTURE_LAB && missing.find(p=>input(p)>=0);
    const candidates = nextInput ? [nextInput] : missing.filter(p=>type!==STRUCTURE_LAB ||
      (plan.labInputs || []).every(i=>Math.max(Math.abs(p.x-i.x),Math.abs(p.y-i.y))<=2));
    const slot = candidates.find(p=>!existing.some(s=>s.pos.x===p.x && s.pos.y===p.y &&
      ('progress' in s || s.structureType!==STRUCTURE_RAMPART || !s.my)));
    if (!slot) {
      blocked ||= candidates[0];
      continue;
    }
    const backlog = colony.sites.reduce((sum,s) => sum + s.progressTotal - s.progress, 0);
    if(record.industryProject && record.industryProject.type!==type)delete record.industryProject;
    if (!mature.safePosition(slot, record.perimeter)) {
      delete record.industryProject;
      record.planning = 'INDUSTRY_INVALID_RESERVATION_' + type;
      return true;
    }
    const required=backlog+CONSTRUCTION_COST[type];
    const available=require('industry.stock').spendable(record,colony.room,undefined,'industry');
    if(record.budget)record.industryProject={type,cost:required,requiredStorage:record.budget.reserveFloor+required};
    if (available < required) {
      record.planning = 'INDUSTRY_WAIT_RESERVE_' + type;
      return true;
    }
    if (!allowed()) { record.planning = 'DEFERRED_CPU'; return true; }
    const result = colony.room.createConstructionSite(slot.x, slot.y, type);
    if (result === OK) {layout.rememberSite(record, slot);delete record.industryProject;}
    record.planning = result === OK ? 'PLACED_RESERVED_' + type : 'INDUSTRY_SITE_FAILED_' + type + '_' + result;
    return true;
  }
  if(!blocked || record.industryProject?.type!==blocked.type)delete record.industryProject;
  if (blocked) record.planning = `INDUSTRY_BLOCKED_${blocked.type}_${blocked.x}_${blocked.y}`;
  return !!blocked;
}
module.exports = {build};
