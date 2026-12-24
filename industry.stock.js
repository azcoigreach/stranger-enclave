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
module.exports = {add,count,total,spendable,initialize,crew,canHaul};
