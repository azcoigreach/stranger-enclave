'use strict';
const stock = require('industry.stock');
const reactions = require('industry.reactions');
const movement = require('movement.local');

/** @param {ColonySnapshot} colony @param {ColonyRecord} record @param {BotMemory} memory @param {Set<string>} evacuated */
function run(colony, record, memory, evacuated) {
  if (colony.controller.level < 6 && !record.industry) return;
  const room = colony.room, state = stock.initialize(record), crew = stock.crew(room);
  const bank = room.storage;
  state.stock = {}; state.transit = {}; state.demand = {};
  // A committed outbound energy job owns the part of its target still missing.
  const assigned=state.haul,terminal=room.terminal;
  if(assigned && bank?.isActive() && terminal?.isActive() && assigned.from===bank.id && assigned.to===terminal.id &&
      assigned.resource===RESOURCE_ENERGY && colony.controller.level>=6 && !colony.hostiles.length){
    if(assigned.targetEnergy===undefined && state.marketStage?.resource===RESOURCE_ENERGY && !state.staging)assigned.market=true;
    assigned.amount=stock.remaining(assigned,room,state);
    assigned.targetEnergy ??= (terminal.store.energy || 0)+assigned.amount;
    if(assigned.amount<=0)delete state.haul;
  }else delete state.haul;
  delete state.inputs;
  state.minerNeeded = false;
  const labs = colony.structures.filter((/** @type {AnyStructure} */ s) => s.structureType === STRUCTURE_LAB && s.my && s.isActive());
  const activeLabs = /** @type {StructureLab[]} */ (labs);
  for (const s of [bank,room.terminal,...activeLabs.filter(l=>!state.boostLabs?.includes(l.id))]) if (s?.isActive()) stock.count(state.stock,s.store);
  for (const c of crew) if (stock.canHaul(c)) stock.count(state.transit,c.store);
  const miners = crew.filter(c=>c.memory.role==='mineralMiner');
  if (state.observedTick !== Game.time) {
    /** @type {Set<string>} */
    const actors = new Set([...(state.miners || []),...miners.map(c=>c.id)]);
    if (actors.size && bank) for (const e of room.getEventLog()) {
      if (e.event===EVENT_TRANSFER && e.data.targetId===bank.id && actors.has(e.objectId))
        stock.add(state.delivered ||= {},e.data.resourceType,e.data.amount);
    }
    state.miners=miners.map(c=>c.id); state.observedTick=Game.time;
  }
  if (!bank?.isActive() || colony.hostiles.length) {
    state.reaction = state.mining = 'WAIT_SAFE_ACTIVE_STORAGE'; return;
  }
  if (colony.controller.level < 6) {
    state.reaction = state.mining = 'WAIT_RCL6';
    runMiners(miners,bank,memory,evacuated);
    return;
  }
  const mineral = room.find(FIND_MINERALS)[0];
  const extractor = colony.structures.find(s=>s.structureType === STRUCTURE_EXTRACTOR && s.my && s.isActive() && mineral && s.pos.isEqualTo(mineral.pos));
  const spendable = stock.spendable(record,room);
  const funded = spendable > 0;
  // Finish recovery after partial courier trips, even when the first delivery crosses the floor.
  if (!funded && record.budget) state.recoveringEnergy = true;
  if (spendable >= recoveryHeadroom(room)) delete state.recoveringEnergy;
  const optional = require('core.runtime').optionalWorkAllowed();
  if (funded && optional) reactions.run(colony,record,activeLabs,state);
  else {
    state.reaction = funded ? 'DEFERRED_CPU' : 'WAIT_RESERVE';
    if (optional) reactions.demand(state,activeLabs.length>0);
  }
  const target = mineral ? Math.max(state.targets?.[mineral.mineralType] ?? 3000, state.demand[mineral.mineralType] || 0) : 0;
  state.mining = !extractor || !mineral ? 'WAIT_EXTRACTOR' : !mineral.mineralAmount ? 'DEPLETED' :
    stock.total(state,mineral.mineralType) >= target ? 'TARGET_MET' : !bank.store.getFreeCapacity() ? 'STORAGE_FULL' :
    !funded ? 'WAIT_RESERVE' : !optional ? 'DEFERRED_CPU' : 'MINING';
  state.minerNeeded = state.mining === 'MINING';
  runMiners(miners,bank,memory,evacuated,mineral,state.minerNeeded && extractor?.structureType===STRUCTURE_EXTRACTOR ? extractor : undefined);
}
/** @param {Creep[]} miners @param {StructureStorage} bank @param {BotMemory} memory @param {Set<string>} evacuated
 * @param {Mineral} [mineral] @param {StructureExtractor} [extractor] */
function runMiners(miners,bank,memory,evacuated,mineral,extractor) {
  for (const c of miners) {
    if (c.spawning || evacuated.has(c.name) || c.room.name!==bank.room.name || !stock.canHaul(c)) continue;
    const mining = mineral && extractor && c.getActiveBodyparts(WORK)>0;
    const cargo = /** @type {ResourceConstant|undefined} */ (Object.keys(c.store).find(k=>c.store[/** @type {ResourceConstant} */ (k)]>0));
    if (!cargo) delete c.memory.mineralReturning;
    else if (!mining || c.store.getFreeCapacity()===0 || (c.ticksToLive || 0)<75) c.memory.mineralReturning=true;
    if (cargo && c.memory.mineralReturning) {
      c.memory.task = 'DELIVER_' + cargo;
      if (c.transfer(bank,cargo)===ERR_NOT_IN_RANGE) movement.move(c,bank.pos,1,memory.block);
    } else if (mining) {
      c.memory.task = 'MINE_' + mineral.mineralType;
      if (!c.pos.isNearTo(mineral)) movement.move(c,mineral.pos,1,memory.block);
      else if (!extractor.cooldown) c.harvest(mineral);
    }
  }
}
/** Recover enough for a capacity-sized courier and at least one mining unit where affordable.
 * @param {Room} room */
function recoveryHeadroom(room) {
  return Math.min(room.energyCapacityAvailable,8*(BODYPART_COST[CARRY]+BODYPART_COST[MOVE]));
}
/** Reservations belong to the live hauler. Losing it releases the job on the next snapshot.
 * @param {ColonySnapshot} colony @param {ColonyRecord} record @param {BotMemory} memory @param {Set<string>} evacuated @param {Map<string,number>} [reservations] */
function haul(colony,record,memory,evacuated,reservations = new Map()) {
  const state = record.industry, bank = colony.room.storage;
  if (!state || !bank?.isActive() || colony.hostiles.length) return;
  const haulers = stock.crew(colony.room).filter(c=>c.memory.role==='industryHauler' && !c.spawning && stock.canHaul(c) &&
    !evacuated.has(c.name) && c.room.name===colony.room.name);
  const terminal = colony.room.terminal;
  const spendable = stock.spendable(record,colony.room);
  const stage=state.marketStage;
  const marketReserve=stage?.resource===RESOURCE_ENERGY && stage.until>=Game.time ? stage.amount : 0;
  // The engine resolves creep withdrawals before market deals. Preserve inventory on the dispatch tick.
  if(state.marketAction===Game.time)return;
  const growthNeed=record.growth ? require('economy.growth').importTarget(record)-(bank.store.energy || 0) : 0;
  const outbound=state.haul?.from===bank.id && state.haul.to===terminal?.id && state.haul.resource===RESOURCE_ENERGY;
  const fundedPickup=outbound && stock.spendable(record,colony.room,reservations,'haul')>0;
  const unfunded=outbound && state.haul && !fundedPickup && !stock.carried(state.haul,colony.room);
  if ((state.recoveringEnergy || growthNeed>0) && terminal?.isActive() && state.shipment?.tick!==Game.time &&
      (!state.haul || unfunded || (!outbound && !haulers.length && spendable<=0))) {
    const feeReserve=Math.max(marketReserve,unfunded ? 0 : state.staging?.energy || 0);
    const recovery = reactions.job(terminal,bank,RESOURCE_ENERGY,Math.min(terminal.store.energy-feeReserve,Math.max(growthNeed,state.recoveringEnergy ? recoveryHeadroom(colony.room)-spendable : 0)));
    if (recovery) {
      state.haul = recovery;
      if(unfunded)delete state.staging;
    }
  }
  if(stage && terminal?.isActive()){
    if(stage.until<Game.time)delete state.marketStage;
    else if(!state.haul && !state.shipment){
      const available=stage.resource===RESOURCE_ENERGY ? Math.max(0,stock.spendable(record,colony.room,reservations)) : bank.store[stage.resource] || 0;
      state.haul=reactions.job(bank,terminal,stage.resource,Math.min(available,stage.amount-(terminal.store[stage.resource] || 0)));
      if(state.haul)state.haul.market=true;
    }
  }
  const delivering = haulers.some(c=>c.store.getUsedCapacity()>0);
  for (const creep of haulers) {
    const cargo = /** @type {ResourceConstant|undefined} */ (Object.keys(creep.store).find(k=>creep.store[/** @type {ResourceConstant} */ (k)] > 0));
    if (cargo) {
      const saved = creep.memory.industryJob;
      const dest = saved?.resource === cargo ? Game.getObjectById(saved.to) : null;
      const usable = dest?.my && dest.isActive() && (dest.store.getFreeCapacity(cargo) || 0) > 0 &&
        (dest.structureType !== STRUCTURE_LAB || state.inputs?.[dest.id] === cargo);
      const target = usable ? dest : bank;
      creep.memory.task = 'DELIVER_' + cargo;
      if (creep.transfer(target,cargo) === ERR_NOT_IN_RANGE) movement.move(creep,target.pos,1,memory.block);
      continue;
    }
    delete creep.memory.industryJob;
    const task = state.haul;
    if (!task || delivering) continue;
    const source = Game.getObjectById(task.from);
    if (!source) continue;
    const bankEnergy = source.id===bank.id && task.resource===RESOURCE_ENERGY;
    const available = bankEnergy ? stock.spendable(record,colony.room,reservations,'haul') : (source.store[task.resource] || 0) -
      (reservations.get(`pickup:${source.id}:${task.resource}`) || 0);
    const space=bankEnergy && terminal?.id===task.to ? terminal.store.getFreeCapacity(task.resource) : Infinity;
    const amount = Math.min(task.amount,creep.store.getFreeCapacity(),available,space);
    if (amount<=0) continue;
    creep.memory.industryJob = {...task,amount};
    creep.memory.task = 'WITHDRAW_' + task.resource;
    const result = creep.withdraw(source,task.resource,amount);
    if (result===OK && bankEnergy) {
      const key = `pickup:${bank.id}`;
      reservations.set(key,(reservations.get(key) || 0)+amount);
      const assigned='industry-pickup:'+bank.id;
      reservations.set(assigned,(reservations.get(assigned)||0)+amount);
    }
    if (result === ERR_NOT_IN_RANGE) movement.move(creep,source.pos,1,memory.block);
    else if (result !== OK) delete creep.memory.industryJob;
    break;
  }
}
/** @param {ColonySnapshot} colony @param {ColonyRecord} record @returns {SpawnRequest|null} */
function request(colony,record) {
  const state = record.industry;
  if (!state || colony.controller.level < 6 || colony.hostiles.length) return null;
  const room = colony.room, crew = stock.crew(room);
  const staffed = /** @param {'industryHauler'|'mineralMiner'} role */ role => crew.some(c=>c.memory.role===role &&
    (c.spawning || (stock.canHaul(c) && (role!=='mineralMiner' || c.getActiveBodyparts(WORK)>0))));
  const role = state.haul && !staffed('industryHauler') ? 'industryHauler' :
    state.minerNeeded && !staffed('mineralMiner') ? 'mineralMiner' : null;
  if (!role) return null;
  const task = state.haul;
  let budget = Math.max(0,stock.spendable(record,room));
  if (role==='industryHauler' && task?.resource===RESOURCE_ENERGY && room.terminal?.isActive() && room.storage?.isActive() &&
      task.from===room.terminal.id && task.to===room.storage.id) {
    budget = Math.max(budget,Math.min(task.amount,room.terminal.store.energy,room.storage.store.getFreeCapacity()));
  }
  // When the only available cash belongs to the unstaffed job, commission the
  // smallest courier and convert exactly its draw to a pool refill on acceptance.
  const minimum=BODYPART_COST[CARRY]+BODYPART_COST[MOVE];
  let industryDraw=0;
  if(role==='industryHauler' && budget<minimum && task && task.from===room.storage?.id &&
      task.to===room.terminal?.id && task.resource===RESOURCE_ENERGY &&
      require('economy.funding').queuedEnergy(record,room)>=minimum-budget &&
      stock.spendable(record,room,undefined,'haul')>=minimum){
    industryDraw=minimum-budget;
    budget=minimum;
  }
  const unit = role === 'industryHauler' ? [CARRY,MOVE] : [WORK,WORK,CARRY,MOVE,MOVE];
  const cost = unit.reduce((sum,p)=>sum+BODYPART_COST[p],0);
  const count = Math.min(role==='industryHauler'?8:4,Math.floor(colony.room.energyCapacityAvailable/cost),
    Math.floor(budget/cost));
  return count>0 ? {role,...(industryDraw ? {industryDraw} : {}),body:Array.from({length:count},()=>unit).flat(),priority:10,reason:'INDUSTRY_DEMAND'} : null;
}
module.exports = {run,haul,request};
