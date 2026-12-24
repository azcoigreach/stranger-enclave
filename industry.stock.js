'use strict';
/** @param {IndustryStock} stock @param {ResourceConstant} resource @param {number} amount */
function add(stock, resource, amount) { stock[resource] = (stock[resource] || 0) + amount; }
/** @param {IndustryStock} stock @param {StoreDefinition} store */
function count(stock, store) {
  for (const resource of /** @type {ResourceConstant[]} */ (Object.keys(store))) {
    if (typeof store[resource] === 'number' && store[resource] > 0) add(stock, resource, store[resource]);
  }
}
/** @param {IndustryRoom} state @param {ResourceConstant} resource */
function total(state, resource) { return (state.stock[resource] || 0) + (state.transit[resource] || 0); }
/** @param {IndustryJob} job @param {Room} room @param {Set<string>} carriers */
function delivered(job,room,carriers){
  return room.getEventLog().reduce((sum,e)=>sum+(e.event===EVENT_TRANSFER && carriers.has(e.objectId) &&
    e.data.targetId===job.to && e.data.resourceType===job.resource ? e.data.amount : 0),0);
}
/** Reconcile a legacy courier's final receipt before its saved assignment is pruned.
 * @param {string} name @param {IndustryJob} trip @param {Room|undefined} room @param {IndustryRoom|undefined} state */
function settleExpired(name,trip,room,state){
  const job=state?.haul;
  if(!room || !job || job.targetEnergy!==undefined || job.resource!==RESOURCE_ENERGY ||
    job.from!==room.storage?.id || job.to!==room.terminal?.id ||
    trip.from!==job.from || trip.to!==job.to || trip.resource!==job.resource)return;
  const tomb=room.find(FIND_TOMBSTONES).find(t=>t.deathTime===Game.time-1 && t.creep?.my && t.creep.name===name);
  if(!tomb)return;
  job.amount=Math.max(0,job.amount-delivered(job,room,new Set([String(tomb.creep.id)])));
  if(!job.amount)delete state.haul;
}
// Legacy jobs record the pickup amount but have no destination target. The last
// tick's matched transfer can already have settled before the upgrade or reset.
/** @param {IndustryJob} job @param {Room} room */
function outstanding(job,room){
  const terminal=room.terminal;
  if(!terminal || job.to!==terminal.id)return job.amount;
  if(job.targetEnergy!==undefined)return Math.min(job.amount,Math.max(0,job.targetEnergy-(terminal.store.energy || 0)));
  const carriers=crew(room).filter(c=>c.memory.industryJob?.from===job.from &&
    c.memory.industryJob.to===job.to && c.memory.industryJob.resource===job.resource);
  if(!carriers.length)return job.amount;
  const ids=new Set(carriers.map(c=>String(c.id)));
  return Math.max(0,job.amount-delivered(job,room,ids));
}
// A refreshed market goal can reduce or cancel its uncollected leg.
/** @param {IndustryJob} job @param {Room} room @param {IndustryRoom|undefined} state */
function remaining(job,room,state){
  const amount=outstanding(job,room);
  if(!job.market)return amount;
  const stage=state?.marketStage;
  return !stage || stage.until<Game.time || stage.resource!==job.resource ? 0 :
    Math.min(amount,Math.max(0,stage.amount-(room.terminal?.store[job.resource] || 0)));
}
/** @param {IndustryJob} job @param {Room} room */
function carried(job,room){
  return crew(room).reduce((sum,c)=>{
    const trip=c.memory.industryJob;
    return sum+(trip?.from===job.from && trip.to===job.to && trip.resource===job.resource ? (c.store[job.resource] || 0) : 0);
  },0);
}
/** @param {ColonyRecord} record @param {Room} room @param {ReadonlyMap<string,number>} [reservations] @param {'industry'|'haul'} [owner] */
function spendable(record,room,reservations,owner) {
  const funding=require('economy.funding');
  const assigned=reservations?.get('industry-pickup:'+room.storage?.id) || 0;
  const overlap=assigned && owner!=='haul' ? Math.min(assigned,funding.queuedEnergy(record,room)) : 0;
  return overlap+(room.storage?.store.energy || 0) - (record.budget ? funding.protectedCash(record,owner,room.storage?.store.energy,room) : Infinity) -
    (reservations?.get(`pickup:${room.storage?.id}`) || 0);
}
/** @param {ColonyRecord} record @returns {IndustryRoom} */
function initialize(record) {
  return record.industry ||= {stock:{}, transit:{}, demand:{}, reaction:'IDLE', mining:'IDLE'};
}
/** @param {Room} room */
function crew(room) {
  return Object.values(Game.creeps).filter(c => c.memory.home === room.name &&
    (c.memory.role === 'industryHauler' || c.memory.role === 'mineralMiner'));
}
/** @param {Creep} creep */
function canHaul(creep) {
  return creep.getActiveBodyparts(CARRY)>0 && creep.getActiveBodyparts(MOVE)>0;
}
/** @param {Creep[]} crew @param {'industryHauler'|'mineralMiner'} role */
function staffed(crew,role){
  return crew.some(c=>c.memory.role===role && (c.spawning ||
    (canHaul(c) && (role!=='mineralMiner' || c.getActiveBodyparts(WORK)>0))));
}
module.exports = {settleExpired,staffed,add,count,total,remaining,carried,spendable,initialize,crew,canHaul};
