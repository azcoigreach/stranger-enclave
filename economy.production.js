'use strict';
const demand = require('economy.demand');

const remaining = (/** @type {Creep} */ c, /** @type {number} */ travel) =>
  c.spawning ? Infinity : (c.ticksToLive || 0) - c.body.length * CREEP_SPAWN_TIME - travel - 10;
const viable = (/** @type {Creep} */ c, /** @type {number} */ travel) => remaining(c,travel)>0;

/**
 * Time until the first required unit of productive capacity needs replacing.
 * Keep the longest-lived parts first so a surplus worker can expire safely.
 * @param {Array<{ticks:number,parts:number}>} crew @param {number} required
 */
function coverageWindow(crew,required){
  if(!required)return Infinity;
  let deadline=0;
  for(const member of crew.sort((a,b)=>b.ticks-a.ticks)){
    deadline=member.ticks;
    required-=member.parts;
    if(required<=0)break;
  }
  return required>0?0:deadline;
}

/** @param {ColonySnapshot} colony @param {EconomyDemand} plan */
function replacementWindow(colony,plan){
  let window=Infinity;
  for(const source of plan.sources){
    if(!source.reachable)continue;
    /** @type {Array<{ticks:number,parts:number}>} */
    const miners=[];
    /** @type {Array<{ticks:number,parts:number}>} */
    const haulers=[];
    for(const c of colony.workers){
      if(c.memory.sourceId!==source.id)continue;
      const miner=c.memory.role==='miner';
      if(!miner&&c.memory.role!=='hauler')continue;
      const ticks=remaining(c,miner?source.travel:source.haulTravel??source.travel);
      const parts=demand.parts(c,miner?WORK:CARRY);
      if(ticks>0&&parts)(miner?miners:haulers).push({ticks,parts});
    }
    window=Math.min(window,coverageWindow(miners,source.work),coverageWindow(haulers,source.carry));
  }
  return window;
}

/** Specialized spawn requests; bootstrap recovery remains in economy.spawn.
 * All targets use body-part throughput, pending creeps, and replacement lead time.
 * @param {ColonySnapshot} colony @param {EconomyDemand} plan
 * @returns {SpawnRequest | null}
 */
function request(colony, plan) {
  const capacity = colony.room.energyCapacityAvailable;
  const assigned = (/** @type {string} */ role, /** @type {SourceDemand} */ source) =>
    colony.workers.filter(c => c.memory.role === role && c.memory.sourceId === source.id &&
      viable(c, role === 'hauler' ? (source.haulTravel ?? source.travel) : source.travel));
  /** @type {SpawnRequest[]} */
  const requests = [];
  for (const source of plan.sources.filter(s => s.reachable)) {
    const miners = assigned('miner', source), haulers = assigned('hauler', source);
    const work = miners.reduce((sum, c) => sum + demand.parts(c, WORK), 0);
    const carry = haulers.reduce((sum, c) => sum + demand.parts(c, CARRY), 0);
    if (work < source.work && miners.length < source.slots) {
      const count = Math.min(source.work - work, Math.floor((capacity - BODYPART_COST[MOVE]) / BODYPART_COST[WORK]));
      if (count > 0) requests.push({ role: 'miner', sourceId: source.id, priority: 2,
        body: [...Array(count).fill(WORK), MOVE], reason: 'SOURCE_WORK_DEFICIT' });
    }
    if (work > 0 && carry < source.carry) {
      const available=carry===0 && colony.room.energyAvailable>=100 ? colony.room.energyAvailable : capacity;
      const count = Math.min(source.carry - carry, Math.floor(available / (BODYPART_COST[CARRY] + BODYPART_COST[MOVE])));
      /** @type {BodyPartConstant[]} */
      const body = [];
      for (let i = 0; i < count; i++) body.push(CARRY, MOVE);
      requests.push({ role: 'hauler', sourceId: source.id, body, priority: carry === 0 ? 1 : 3, reason: 'SOURCE_HAUL_DEFICIT' });
    }
  }
  const storage = colony.room.storage;
  if (storage && storage.my && storage.isActive?.() !== false &&
    (storage.store.getUsedCapacity(RESOURCE_ENERGY) > 0 || demand.sourceHaulers(colony).length > 0) &&
    !colony.workers.some(c => c.memory.role === 'distributor' && viable(c, 25))) {
    const pairs = Math.min(6, Math.floor(capacity / (BODYPART_COST[CARRY] + BODYPART_COST[MOVE])));
    /** @type {BodyPartConstant[]} */
    const body = [];
    for (let i = 0; i < pairs; i++) body.push(CARRY, MOVE);
    if (body.length) requests.push({role:'distributor', body, priority:3, reason:'STORAGE_DELIVERY'});
  }
  const budget=Memory.enclave && Memory.enclave.colonies[colony.room.name]?.budget;
  const engineers=colony.workers.filter(c=>c.memory.role==='engineer' && viable(c,50));
  const engineering=engineers.reduce((sum,c)=>sum+demand.parts(c,WORK),0);
  if (budget && engineering<budget.engineerWork) {
    const units=Math.min(5,budget.engineerWork-engineering,Math.floor(capacity/250));
    /** @type {BodyPartConstant[]} */
    const body=[];
    for(let i=0;i<units;i++) body.push(WORK,CARRY,MOVE,MOVE);
    if(body.length) requests.push({role:'engineer',body,priority:3.5,reason:'DEFENSE_WORK_DEFICIT'});
  }
  const workers = colony.workers.filter(c => c.memory.role === 'bootstrap' && viable(c, 50));
  const workerWork = workers.reduce((sum, c) => sum + demand.parts(c, WORK), 0);
  if (workerWork < plan.workerWork && (plan.workerSlots===undefined || workers.length<plan.workerSlots)) {
    const units = Math.min(3, Math.floor(capacity / 200),
      plan.localWorkerWork===undefined ? Infinity : plan.workerWork-workerWork);
    /** @type {BodyPartConstant[]} */
    const body = [];
    for (let i = 0; i < units; i++) body.push(WORK, CARRY, MOVE);
    requests.push({ role: 'bootstrap', body, priority: 4, reason: 'CONTROLLER_WORK_DEFICIT' });
  }
  requests.sort((a, b) => a.priority - b.priority || (a.sourceId || '').localeCompare(b.sourceId || ''));
  return requests[0] || null;
}
module.exports = { request, viable, replacementWindow };
