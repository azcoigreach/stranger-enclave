'use strict';
const mining = require('economy.mining');
const cpu = require('core.cpu');
const config = require('core.config');
/** @type {(name:string,key:string,fn:()=>EconomyDemand,change:string)=>EconomyDemand} */
const workforce=cpu.derived('workforce');

/** Production/transport demand, independent of desired creep counts. Routes are cached
 * in the colony record until their scheduled refresh. No game intents; failed routes remain explicit.
 * @param {ColonySnapshot} colony
 */
function specialized(colony) {
  return colony.room.energyCapacityAvailable >= 5 * BODYPART_COST[WORK] + BODYPART_COST[MOVE] ||
    colony.workers.some(c => c.memory.role === 'miner' || c.memory.role === 'hauler');
}

/** A scheduled project accumulates its budget until the planner next checks admission.
 * @param {ColonySnapshot} colony */
function savingForIndustry(colony) {
  return colony.controller.level>=6 && !colony.hostiles.length &&
    !!Memory.enclave?.colonies[colony.room.name]?.industryProject &&
    colony.controller.ticksToDowngrade >= require('core.config').downgradeUrgency;
}
// A working storage starts reserve recovery as soon as the room budget is sampled.
/** @param {ColonySnapshot} colony */
function recovering(colony) {
  const record=Memory.enclave?.colonies[colony.room.name];
  const floor=record?.budget ? require('economy.funding').protectedCash(record) : undefined;
  const storage = colony.room.storage;
  return floor !== undefined && storage?.my && (storage.store.getUsedCapacity(RESOURCE_ENERGY) < floor || savingForIndustry(colony));
}

/** @param {Creep} creep */
function canCarry(creep) {
  return !creep.spawning && !creep.memory.evacuation &&
    creep.getActiveBodyparts(CARRY) > 0 && creep.getActiveBodyparts(MOVE) > 0;
}

/** @param {ColonySnapshot} colony */
function sourceHaulers(colony) {
  return colony.workers.filter(c => c.memory.role === 'hauler' && canCarry(c) &&
    colony.sources.some(source => source.id === c.memory.sourceId));
}

/** @param {Creep} creep @param {BodyPartConstant} type */
function parts(creep, type) { return creep.getActiveBodyparts(type); }

/** @param {ColonySnapshot} colony @param {Source} source @param {ColonyRecord} record */
function route(colony, source, record) {
  if (!record.routes) record.routes = {};
  const cached = record.routes[source.id];
  if (cached && Game.time < (cached.next ?? cached.tick+config.intervals.demandRoute)) return cached;
  // Stagger the first routine refresh after a cold start. Failed routes
  // retry at the original period. Physical mining access is checked separately.
  const name=colony.room.name;
  const period=config.intervals.demandRoute;
  const offset=cached ? 0 : cpu.phase('demandRoute',name)%Math.min(period,config.intervals.planning);
  const result=cpu.track('demandRoute:'+name,()=>survey(colony,source),cached?undefined:'NEW_ROUTE',
    Game.time+period+offset);
  const next=Game.time+period+(result.reachable?offset:0);
  return record.routes[source.id]={...result,tick:Game.time,next};
}

/** @param {ColonySnapshot} colony @param {Source} source */
function survey(colony,source) {
  const terrain = colony.room.getTerrain();
  const roads = new Set(colony.structures.filter(s => s.structureType === STRUCTURE_ROAD).map(s => `${s.pos.x},${s.pos.y}`));
  const goals = [...colony.spawns.map(s => ({ pos: s.pos, range: 1 })), { pos: colony.controller.pos, range: 3 }];
  let roundTrip = 0, minerTravel = 0, haulTravel = 0, reachable = Boolean(colony.spawns.length);
  for (const goal of goals) {
    const path = source.pos.findPathTo(goal.pos, { range: goal.range, maxRooms: 1, ignoreCreeps: true, maxOps: 3000 });
    const end = path[path.length - 1];
    if (!source.pos.inRangeTo(goal.pos, goal.range) && (!end ||
        Math.max(Math.abs(end.x - goal.pos.x), Math.abs(end.y - goal.pos.y)) > goal.range)) { reachable = false; break; }
    const loaded = path.reduce((sum, step) => sum + (roads.has(`${step.x},${step.y}`) ? 1 :
      (terrain.get(step.x, step.y) & TERRAIN_MASK_SWAMP ? 5 : 1)), 0);
    roundTrip = Math.max(roundTrip, path.length + loaded + 4);
    haulTravel = Math.max(haulTravel, path.length);
    minerTravel = Math.max(minerTravel, loaded * 5);
  }
  return { roundTrip, minerTravel, haulTravel, reachable };
}

/** @param {ColonySnapshot} colony @param {ColonyRecord} record @returns {EconomyDemand} */
function plan(colony, record) {
  const enabled = specialized(colony);
  mining.assign(colony);
  const geometry = mining.slots(colony);
  if (!enabled) return { specialized: false, sources: [], workerWork: 0, income: 0 };
  const origins=colony.spawns.map(s=>s.id).join('/');
  if(record.routeOrigins!==origins){
    if(record.routeOrigins!==undefined || !colony.spawns.length)delete record.routes;
    record.routeOrigins=origins;
  }
  const transports=colony.sources.map(source=>route(colony,source,record));
  // Size transport for what can fit at the source. Keep the full WORK target
  // for replacements and the strategic income estimate for development.
  const affordable=Math.max(0,Math.floor((colony.room.energyCapacityAvailable-BODYPART_COST[MOVE])/BODYPART_COST[WORK]));
  const rates=colony.sources.map(source=>{
    const full=source.energyCapacity/ENERGY_REGEN_TIME;
    const slots=geometry.get(source.id)?.length || 0;
    let work=slots*affordable;
    if (work*HARVEST_POWER>=full) return full;
    // A lost extension must not strand a larger incumbent's output.
    for (const c of colony.workers) {
      if (c.memory.role==='miner' && colony.mining?.get(c.name)?.source.id===source.id)
        work+=Math.max(0,parts(c,WORK)-affordable);
    }
    return Math.min(full,work*HARVEST_POWER);
  });
  const key=colony.sources.map((s,i)=>[s.id,s.energyCapacity,geometry.get(s.id)?.length,rates[i],
    transports[i].reachable,transports[i].roundTrip,transports[i].minerTravel,transports[i].haulTravel].join('/')).join('|');
  const desired=workforce(colony.room.name,key,()=>{
    const sources = colony.sources.map((source,i) => {
      const transport = transports[i];
      const income = source.energyCapacity / ENERGY_REGEN_TIME;
      return { id: source.id, work: Math.ceil(income / HARVEST_POWER),
        carry: Math.max(2, Math.ceil(income * transport.roundTrip / CARRY_CAPACITY)),
        // A new hauler approaches empty. Use miner travel for legacy routes until their scheduled refresh.
        haulTravel: transport.haulTravel ?? transport.minerTravel, travel: transport.minerTravel,
        slots: (geometry.get(source.id) || []).length,
        reachable: transport.reachable && (geometry.get(source.id) || []).length > 0, income };
    });
    const income = sources.filter(s => s.reachable).reduce((sum, source) => sum + source.income, 0);
    const infrastructureCost = sources.reduce((sum, s) => sum + s.work * BODYPART_COST[WORK] +
      BODYPART_COST[MOVE] + s.carry * (BODYPART_COST[CARRY] + BODYPART_COST[MOVE]), 0);
    // Generalist WORK costs 200 energy per WORK/CARRY/MOVE unit, amortized over lifespan.
    const workerWork = Math.max(2, Math.floor((income - infrastructureCost / CREEP_LIFE_TIME) /
      (UPGRADE_CONTROLLER_POWER + 200 / CREEP_LIFE_TIME)));
    // Price the same full buildout as before for generalists. Savings while
    // extensions are incomplete cannot fund an additional permanent worker.
    sources.forEach((s,i)=>{
      if (rates[i]<s.income) s.carry=Math.max(2,Math.ceil(rates[i]*transports[i].roundTrip/CARRY_CAPACITY));
    });
    return {specialized:true,sources,workerWork,income};
  },'SOURCE_OR_ROUTE');
  const reserveMode = recovering(colony) && !require('economy.construction').assignment(colony).focused;
  return reserveMode ? {...desired,workerWork:Math.min(desired.workerWork,4)} : require('economy.upgrading').plan(colony,record,desired);
}

/** Mirror the spawn coordinator's rescue and replacement accounting without issuing intents.
 * @param {ColonySnapshot} colony */
function localWorkforce(colony) {
  const generalists = [...colony.workers.filter(c => c.memory.role === 'bootstrap'),
    ...require('colony.snapshot').assigned(colony.room.name).filter(c=>c.memory.role==='bootstrap'&&c.memory.evacuation&&c.room.name!==colony.room.name)];
  const leadTime = require('core.config').maxWorkerUnits * 3 * CREEP_SPAWN_TIME + 50;
  const viable = generalists.filter(c => c.spawning || (c.ticksToLive || 0) > leadTime).length;
  const pending = colony.spawns.filter(s => s.spawning && !Game.creeps[s.spawning.name] && !['defender','spawnGuard'].includes(Memory.creeps[s.spawning.name]?.role||'')).length;
  return {generalists,viable,pending,leadTime};
}
module.exports = { localWorkforce, savingForIndustry, recovering, specialized, parts, plan, canCarry, sourceHaulers };
