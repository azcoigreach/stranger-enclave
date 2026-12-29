'use strict';
const demand = require('economy.demand');
const construction = require('economy.construction');
const movement = require('movement.local');
const config = require('core.config');
const cargo = require('economy.cargo');
const travel = require('economy.travel');
const links = require('economy.links');

/** @param {ColonySnapshot} colony */
function ownedStorage(colony) {
  const storage = colony.room.storage;
  return storage?.my && storage.isActive?.() !== false ? storage : undefined;
}

/** Keep one source carrier on storage while the distributor handles normal local demand.
 * Prefer a staffed source, then carrying capacity. Snapshot name order breaks ties.
 * @param {ColonySnapshot} colony @param {Creep} creep */
function suppliesStorage(colony, creep) {
  if(colony.bankCarrier===undefined){
    const selected=chooseCarrier(colony);
    if(!require('colony.snapshot').active())return selected===creep;
    colony.bankCarrier=selected || null;
  }
  return colony.bankCarrier===creep;
}
/** All selection inputs are fixed during this colony's worker phase.
 * @param {ColonySnapshot} colony */
function chooseCarrier(colony) {
  if (!ownedStorage(colony) || colony.hostiles.length || colony.controller.ticksToDowngrade < config.downgradeUrgency ||
      !colony.workers.some(c => c.memory.role === 'distributor' && demand.canCarry(c))) return false;
  const recoveryCost = BODYPART_COST[WORK] + BODYPART_COST[CARRY] + BODYPART_COST[MOVE];
  if (colony.room.energyAvailable < recoveryCost || colony.structures.some(s =>
    s.structureType === STRUCTURE_TOWER && s.my && s.store.getUsedCapacity(RESOURCE_ENERGY) < 500)) return false;

  const mined = new Set(colony.workers.filter(c => c.memory.role === 'miner' && !c.spawning &&
    !c.memory.evacuation && c.getActiveBodyparts(WORK) > 0).map(c => c.memory.sourceId));
  const carriers = demand.sourceHaulers(colony);
  carriers.sort((a, b) => Number(mined.has(b.memory.sourceId)) - Number(mined.has(a.memory.sourceId)) ||
    b.getActiveBodyparts(CARRY) - a.getActiveBodyparts(CARRY));
  return carriers.length > 1 && carriers[0];
}

/** Consumer refill hysteresis leaves time to bank cargo between worker deliveries.
 * Builders and controller emergencies keep full refills. Without usable storage, retain bootstrap behavior.
 * @param {StructureSpawn | StructureExtension | StructureTower | StructureLink | StructureStorage | Creep} target
 * @param {ColonySnapshot} colony @param {Set<string>} builders
 */
function deliveryNeed(target, colony, builders) {
  const free = target.store.getFreeCapacity(RESOURCE_ENERGY);
  if ('body' in target) {
    const receiver=links.network(colony).controller;
    if(receiver && target.pos.inRangeTo(receiver,1) && receiver.store.getUsedCapacity(RESOURCE_ENERGY)>0) return 0;
  }
  if (!('body' in target)) return free;
  const storage = ownedStorage(colony);
  if (!storage || !storage.store.getFreeCapacity(RESOURCE_ENERGY) || builders.has(target.name) ||
    colony.controller.ticksToDowngrade < config.downgradeUrgency) return free;
  const energy = target.store.getUsedCapacity(RESOURCE_ENERGY), capacity = energy + free;
  const work = target.getActiveBodyparts(WORK);
  const low = Math.min(capacity / 2, work * config.storageWorkerRefillTicks);
  const desired = Math.min(capacity, work * config.storageWorkerBufferTicks);
  return energy < low ? Math.max(0, desired - energy) : 0;
}

/** A storage distributor services the controller buffer during active spawning.
 * Source haulers retain ordinary spawn/tower priority; recovery can interrupt service.
 * @param {Creep | undefined} creep @param {ColonySnapshot} colony */
function serviceLink(creep,colony){
  if(!creep || creep.memory.role!=='distributor')return undefined;
  const {hub,controller}=links.network(colony),storage=colony.room.storage;
  const rec=Memory.enclave?.colonies[colony.room.name];
  const floor=rec?.budget ? require('economy.funding').protectedCash(rec) : config.reserveFloor;
  const sourceHauler=colony.workers.some(c=>!c.spawning&&c.memory.role==='hauler'&&c.getActiveBodyparts(CARRY)>0&&c.getActiveBodyparts(MOVE)>0);
  const recovery=colony.spawns.some(s=>!s.spawning)&&colony.room.energyAvailable<colony.room.energyCapacityAvailable;
  const urgentTower=colony.structures.some(s=>s.structureType===STRUCTURE_TOWER&&s.my&&
    (s.store.getUsedCapacity(RESOURCE_ENERGY)<500 || colony.hostiles.length>0&&s.store.getFreeCapacity(RESOURCE_ENERGY)>0));
  if(!hub||!controller||hub===controller||!storage?.my||storage.store.getUsedCapacity(RESOURCE_ENERGY)<=floor||!sourceHauler||recovery||urgentTower){
    creep.memory.feedingLink=false;return undefined;
  }
  const buffered=hub.store.getUsedCapacity(RESOURCE_ENERGY)+controller.store.getUsedCapacity(RESOURCE_ENERGY);
  if(buffered<config.linkRefillLow)creep.memory.feedingLink=true;
  if(buffered>=config.linkRefillTarget)creep.memory.feedingLink=false;
  return creep.memory.feedingLink ? hub : undefined;
}

/** Shared combat refill order. Account for incoming loads so the next carrier can fund a defender.
 * @param {ColonySnapshot} colony @param {Map<string,number>} reservations */
function defenseSupplies(colony,reservations) {
  /** @type {Array<StructureSpawn | StructureExtension | StructureTower>} */
  const lowTowers=[], spawning=[], topOff=[];
  for(const s of colony.structures){
    if(s.structureType!==STRUCTURE_TOWER && s.structureType!==STRUCTURE_SPAWN && s.structureType!==STRUCTURE_EXTENSION)continue;
    const incoming=reservations.get(s.id)||0;
    if(!s.my || s.isActive?.()===false || s.store.getFreeCapacity(RESOURCE_ENERGY)<=incoming)continue;
    if(s.structureType!==STRUCTURE_TOWER)spawning.push(s);
    else if(s.store.getUsedCapacity(RESOURCE_ENERGY)+incoming<config.defense.refillShots*TOWER_ENERGY_COST)lowTowers.push(s);
    else topOff.push(s);
  }
  lowTowers.sort((a,b)=>a.store.energy+(reservations.get(a.id)||0)-b.store.energy-(reservations.get(b.id)||0)||
    a.id.localeCompare(b.id));
  if(colony.room.energyAvailable<SPAWN_ENERGY_CAPACITY&&colony.spawns.some(s=>!s.spawning)){
    const split=lowTowers.findIndex(t=>t.store.energy+(reservations.get(t.id)||0)>=config.defense.recoveryShots*TOWER_ENERGY_COST);
    if(split>=0)return [...lowTowers.slice(0,split),...spawning,...lowTowers.slice(split),...topOff];
  }
  return [...lowTowers,...spawning,...topOff];
}

/**
 * Build the static half of demand once per worker roster. Never cache the
 * unfilled amount: pending trips move to the tick map during dispatch.
 * @param {ColonySnapshot} colony
 * @param {ReturnType<typeof construction.assignment>} plan
 */
function requests(colony,plan) {
  if(colony.deliveryRequests?.roster===colony.workers)return colony.deliveryRequests;
  /** @type {Array<StructureSpawn | StructureExtension>} */
  const pool=[];
  /** @type {StructureTower[]} */
  const towers=[];
  /** @type {Map<string,number>} */
  const need=new Map();
  /** @type {Map<string,number>} */
  const rate=new Map();
  for(const s of colony.structures){
    if(s.structureType!==STRUCTURE_SPAWN && s.structureType!==STRUCTURE_EXTENSION && s.structureType!==STRUCTURE_TOWER)continue;
    if(!s.my || s.isActive?.()===false)continue;
    const free=s.store.getFreeCapacity(RESOURCE_ENERGY);
    if(!free)continue;
    need.set(s.id,free);
    if(s.structureType===STRUCTURE_TOWER)towers.push(s);
    else pool.push(s);
  }
  const recovering=!!demand.recovering(colony);
  const consumers=plan.workers.filter(worker=>{
    const builder=plan.builders.has(worker.name);
    if(recovering && !plan.urgent && worker!==plan.workers[0] && !builder)return false;
    const amount=deliveryNeed(worker,colony,plan.builders);
    if(!amount)return false;
    need.set(worker.id,amount);
    rate.set(worker.id,Math.max(1,worker.getActiveBodyparts(WORK)*(builder?BUILD_POWER:UPGRADE_CONTROLLER_POWER)));
    return true;
  });
  const board={roster:colony.workers,pool,towers,consumers,need,rate,recovering};
  if(require('colony.snapshot').active())colony.deliveryRequests=board;
  return board;
}

/** @param {Creep} creep @param {ColonySnapshot} colony
 * @param {Map<string,number>} reservations @param {WorkerTurn} work */
function inbound(creep,colony,reservations,work) {
  const emergency=colony.hostiles.length || colony.controller.ticksToDowngrade<config.downgradeUrgency;
  /** @param {string} id */
  return id=>(reservations.get(id)||0)+(emergency ? 0 :
    work.assignments?.outstanding(creep.name,'DELIVER',id)||0);
}

/** @param {ColonySnapshot} colony @param {Creep} creep @param {Map<string,number>} reservations
 * @param {ReturnType<typeof construction.assignment>} plan
 * @param {ReturnType<typeof requests>} board @param {(id:string)=>number} incoming
 * @param {boolean} [rank] Only loaded carriers need a ranked list.
 * @returns {Array<StructureSpawn | StructureExtension | StructureTower | StructureLink | Creep>}
 */
function recipients(colony,creep,reservations,plan,board,incoming,rank=true) {
  /** @type {Array<StructureSpawn | StructureExtension | StructureTower | StructureLink | Creep>} */
  const targets=[];
  const network=links.network(colony);
  const distributor=creep.memory.role==='distributor';
  if(colony.hostiles.length){
    targets.push(...defenseSupplies(colony,reservations));
    if(distributor)return targets;
  } else {
    // Compare approach distance within a supply tier. Never reorder the
    // shared roster or replace combat priorities with travel estimates.
    /** @param {Structure} a @param {Structure} b */
    const nearer=(a,b)=>creep.pos.getRangeTo(a)-creep.pos.getRangeTo(b)||a.id.localeCompare(b.id);
    targets.push(...(rank ? board.pool.slice().sort(nearer) : board.pool));
    if(!distributor)targets.push(...(rank ? board.towers.slice().sort(nearer) : board.towers));
  }
  if(distributor){
    const saving=demand.savingForIndustry(colony);
    const service=saving ? undefined : serviceLink(creep,colony);
    if(service)targets.unshift(service);
    const hub=network.hub;
    if(hub && !service && !saving && ownedStorage(colony) && (network.controller ||
        colony.room.storage?.pos.inRangeTo(hub,2) || Memory.enclave?.colonies[colony.room.name]?.links))targets.push(hub);
    return targets;
  }
  if(!board.recovering && network.hub && network.controller)targets.push(network.hub);
  if(!rank)return targets.concat(board.consumers);
  // Prefer a low work buffer and a short approach. The range estimate
  // affects ordering only: never reserve predicted future free capacity.
  const upgrader=plan.workers[0],controller=colony.controller;
  const missed=CONTROLLER_DOWNGRADE[controller.level]-controller.ticksToDowngrade>=CONTROLLER_DOWNGRADE_RESTORE;
  const ranked=[];
  for(const worker of board.consumers){
    const held=incoming(worker.id);
    if(held>=(board.need.get(worker.id)||0))continue;
    const buffer=(worker.store.energy+held)/(board.rate.get(worker.id)||1);
    const builder=plan.builders.has(worker.name);
    const upkeep=plan.focused && missed && worker===upgrader && !builder && buffer<config.storageWorkerRefillTicks;
    const distance=Math.max(0,creep.pos.getRangeTo(worker)-1);
    ranked.push({worker,upkeep,builder,score:buffer+distance});
  }
  ranked.sort((a,b)=>Number(b.upkeep)-Number(a.upkeep)||a.score-b.score||
    (plan.focused ? Number(b.builder)-Number(a.builder) : 0)||a.worker.name.localeCompare(b.worker.name));
  for(const row of ranked)targets.push(row.worker);
  return targets;
}

/** Source carriers withdraw only outstanding home demand during output gaps;
 * distributors load a batch when demand exists, retaining spare cargo for upcoming refills.
 * A full source never prevents distributor deliveries.
 * @param {Creep} creep @param {ColonySnapshot} colony @param {BlockBounds} block @param {Map<string,number>} reservations
 * @param {WorkerTurn} work
 */
function withdrawForDemand(creep, colony, block, reservations, work) {
  const bank = ownedStorage(colony), terminal=colony.room.terminal;
  const bankAvailable=(bank?.store.energy || 0)-(reservations.get(`pickup:${bank?.id}`) || 0);
  const storage=bankAvailable<=0 && colony.hostiles.length && terminal?.my && terminal.isActive() ? terminal : bank;
  if (!storage || travel.blocked(creep,work,storage.id)) return false;
  const plan = construction.assignment(colony);
  const board=requests(colony,plan),incoming=inbound(creep,colony,reservations,work);
  const targets=recipients(colony,creep,reservations,plan,board,incoming,false);
  const rec=Memory.enclave?.colonies[colony.room.name];
  const funding=require('economy.funding');
  const protect=rec && (rec.investment || rec.replacementReserve || rec.spawnRefill || rec.forwardReserve ||
    rec.claimReserve || rec.campaignReserve || funding.bridge(rec) || funding.project(rec) || funding.queuedEnergy(rec,colony.room)) && !colony.hostiles.length && !plan.urgent && !plan.focused;
  let priority=0,neededEnergy=0;
  for(const target of targets){
    const need=board.need.get(target.id) ?? deliveryNeed(target,colony,plan.builders);
    const gap=Math.max(0,need-incoming(target.id));
    neededEnergy+=gap;
    if('structureType' in target && target.structureType!==STRUCTURE_LINK)priority+=gap;
  }
  const issued = reservations.get(`pickup:${storage.id}`) || 0;
  const reserved = issued + (work.assignments?.outstanding(creep.name,'COLLECT',storage.id) || 0);
  if (neededEnergy <= reserved) return false;
  const stock=storage.store.getUsedCapacity(RESOURCE_ENERGY)-reserved;
  const bypass=protect ? Math.max(0,priority-(reservations.get('priority:'+storage.id)||0)) : 0;
  const free=protect ? Math.max(0,stock-funding.protectedCash(rec,undefined,undefined,colony.room)) : stock;
  const amount = Math.min(creep.store.getFreeCapacity(RESOURCE_ENERGY), stock, free+bypass,
    creep.memory.role === 'distributor' ? Infinity : neededEnergy - reserved);
  if (amount <= 0) return false;
  creep.memory.task = creep.memory.role === 'distributor' ? 'DISTRIBUTE_WITHDRAW' : 'HAUL_STORAGE_WITHDRAW';
  creep.memory.lastAction = creep.withdraw(storage, RESOURCE_ENERGY, amount);
  // Only an accepted withdrawal can consume emergency spending authority.
  // Leave the protected portion available for an adjacent distributor.
  const accepted=creep.memory.lastAction===OK;
  const commitment=accepted ? amount : Math.min(amount,free);
  if (cargo.commit(work,creep,'COLLECT',storage,commitment,creep.memory.lastAction,
      ()=>movement.move(creep,storage.pos,1,block))) {
    if(accepted && protect)reservations.set('priority:'+storage.id,(reservations.get('priority:'+storage.id)||0)+Math.min(bypass,amount));
    if(commitment)reservations.set(`pickup:${storage.id}`,issued+commitment);
    if(accepted)creep.memory.working=true;
  }
  return true;
}

/** One adjacent carrier can wait beside a working miner if another exit is open.
 * Leave narrow approaches to collectors and miners.
 * @param {Creep} creep @param {ColonySnapshot} colony @param {Source} source
 * @param {BlockBounds} block @param {Map<string,number>} reservations */
function waitForOutput(creep,colony,source,block,reservations) {
  const room=colony.room, terrain=room.getTerrain();
  const mine=colony.workers.find(c=>c.memory.role==='miner' && c.memory.sourceId===source.id &&
    c.memory.miningSpot && !c.spawning && c.pos.getRangeTo(c.memory.miningSpot.x,c.memory.miningSpot.y)===0);
  const station=[...(colony.mining?.values() || [])].find(a=>a.source===source)?.pos;
  const anchor=mine?.pos || (station && room.getPositionAt(station.x,station.y)) || source.pos;
  if (!creep.pos.inRangeTo(anchor,4)) return movement.move(creep,anchor,3,block);
  const traffic=require('movement.yield');
  const occupied=new Set([...room.find(FIND_CREEPS),...room.find(FIND_POWER_CREEPS),...colony.workers,
    ...room.find(FIND_DROPPED_RESOURCES),...colony.structures,...colony.sites,...colony.sources,
    ...room.find(FIND_MINERALS),colony.controller].filter(o=>o!==creep).map(o=>o.pos.y*50+o.pos.x));
  const ready='ready:'+source.id;
  const standby=mine && !creep.store.energy && source.energy && !reservations.has(ready) && creep.pos.inRangeTo(anchor,1);
  const walkable=(/** @type {number} */ x,/** @type {number} */ y)=>x>0 && x<49 && y>0 && y<49 &&
    !(terrain.get(x,y)&TERRAIN_MASK_WALL) && !occupied.has(y*50+x) && !traffic.denied(creep,{x,y});
  // Do not wait on a mine's only exit, even if the outer side is open.
  const hasExit=standby && require('planning.grid').neighbors(anchor.y*50+anchor.x)
    .some(i=>creep.pos.getRangeTo(i%50,Math.floor(i/50))>0 && walkable(i%50,Math.floor(i/50)));
  /** @param {number} x @param {number} y */
  function clear(x,y) {
    if (!walkable(x,y) || reservations.has('wait:'+room.name+':'+(y*50+x)) ||
        colony.sources.some(s=>s.pos.getRangeTo(x,y)<=1) || colony.controller.pos.getRangeTo(x,y)<=3 ||
        colony.spawns.some(s=>s.pos.getRangeTo(x,y)<=1)) return false;
    let open=0;
    for (let dx=-1;dx<=1;dx++) for (let dy=-1;dy<=1;dy++) if ((dx||dy) && walkable(x+dx,y+dy)) open++;
    return open>=5;
  }
  if ((hasExit || !creep.pos.inRangeTo(anchor,1)) && clear(creep.pos.x,creep.pos.y)) {
    if (hasExit) reservations.set(ready,1);
    return;
  }
  const choices=[];
  for (let x=anchor.x-4;x<=anchor.x+4;x++) for (let y=anchor.y-4;y<=anchor.y+4;y++) {
    const distance=creep.pos.getRangeTo(x,y), range=anchor.getRangeTo(x,y);
    if (distance && range>=2 && clear(x,y)) choices.push({x,y,distance,range});
  }
  choices.sort((a,b)=>a.distance-b.distance || a.range-b.range || a.x-b.x || a.y-b.y);
  for (const p of choices.slice(0,4)) {
    const target=room.getPositionAt(p.x,p.y);
    if (!target || movement.move(creep,target,0,block)===ERR_NO_PATH) continue;
    reservations.set('wait:'+room.name+':'+(p.y*50+p.x),1);
    return;
  }
}

/** Rank collectible energy per approach step plus the pickup tick. Keep
 * containers behind drops, including loose energy within immediate reach.
 * @param {Creep} creep @param {Source} source @param {Resource[]} drops
 * @param {StructureContainer[]} containers @param {Map<string,number>} reservations
 * @param {WorkerTurn} work
 * @returns {LocalPickup[]} */
function pickups(creep,source,drops,containers,reservations,work) {
  const free=creep.store.getFreeCapacity(RESOURCE_ENERGY);
  /** @param {Resource | StructureContainer} target */
  const job=target=>{
    const key='pickup:'+target.id;
    const stock='structureType' in target ? target.store.getUsedCapacity(RESOURCE_ENERGY) : target.amount;
    // Adjacent collectors are planned before travelers as in #139.
    const held=work.assignments?.outstanding(creep.name,'COLLECT',target.id) || 0;
    const amount=Math.min(free,stock-(reservations.get(key) || 0)-held);
    const range=creep.pos.getRangeTo(target);
    return {target,key,amount,range,score:amount/Math.max(1,range)};
  };
  const saved=work.assignments?.current(creep.name);
  const jobs=drops.filter(d=>d.pos.inRangeTo(source,2) || creep.pos.inRangeTo(d,1))
    .map(job).filter(j=>j.amount>0);
  const bins=containers.map(job).filter(j=>j.amount>0);
  // A valid retained destination wins within its supply tier. Keep the
  // ranked alternatives for an immediate retry when movement fails.
  const peers=jobs.length ? jobs : bins;
  const preferred=saved?.type==='COLLECT' &&
    peers.find(j=>j.target.id===saved.target && j.amount>=saved.amount);
  if (preferred) peers.splice(peers.indexOf(preferred),1);
  jobs.sort((a,b)=>b.score-a.score || a.range-b.range || a.target.id.localeCompare(b.target.id));
  if (preferred) peers.unshift(preferred);
  return jobs.concat(bins);
}

/** Reserve one actual first choice for each adjacent empty carrier before
 * travelers compete for the remainder. Only the owner executes its intent.
 * @param {ColonySnapshot} colony @param {Source} source @param {Resource[]} drops
 * @param {StructureContainer[]} containers @param {Map<string,number>} reservations
 * @param {WorkerTurn} work */
function adjacentPickups(colony,source,drops,containers,reservations,work) {
  if (!drops.length && !containers.length) return;
  if (colony.pickups?.reservations!==reservations)
    colony.pickups={reservations,planned:new Set(),claims:new Map()};
  const {planned,claims}=colony.pickups;
  if (planned.has(source.id)) return claims;
  planned.add(source.id);
  for (const c of colony.workers) {
    if (c.memory.role!=='hauler' || c.memory.sourceId!==source.id || c.store.energy ||
        !demand.canCarry(c) || require('movement.yield').held(c) || reservations.has('traffic:'+c.id)) continue;
    // Existing owners revalidate their own trip at dispatch. New local
    // claims can cover only the stock remaining after pending trips.
    if (work.assignments?.current(c.name)) continue;
    if (!drops.some(d=>c.pos.inRangeTo(d,1)) && !containers.some(s=>c.pos.inRangeTo(s,1))) continue;
    const best=pickups(c,source,drops,containers,reservations,work)[0];
    if (!best || best.range>1 || travel.blocked(c,work,best.target.id)) continue;
    reservations.set(best.key,(reservations.get(best.key) || 0)+best.amount);
    claims.set(c.name,best);
  }
  return claims;
}

/** Source-assigned hauling. Per-tick reservations coordinate both pickup and delivery.
 * Carries energy to spawn/extensions, then towers to capacity, then low worker buffers and storage.
 * @param {Creep} creep @param {ColonySnapshot} colony @param {BlockBounds} block
 * @param {Map<string, number>} reservations
 * @param {WorkerTurn} [work]
 */
function run(creep, colony, block, reservations, work = {}) {
  if (creep.spawning || work.assignments?.taken(creep.name)) return;
  const energy = creep.store.getUsedCapacity(RESOURCE_ENERGY);
  if (!energy) creep.memory.working = false;
  if (!creep.store.getFreeCapacity(RESOURCE_ENERGY)) creep.memory.working = true;
  if (creep.memory.role === 'distributor') {
    if (energy > 0) return deliver(creep, colony, block, reservations, false, work);
    if (withdrawForDemand(creep, colony, block, reservations, work)) return;
    const storage = ownedStorage(colony);
    if (!storage) creep.memory.task = 'DISTRIBUTOR_WAIT_STORAGE';
    else if (!storage.store.getUsedCapacity(RESOURCE_ENERGY)) creep.memory.task = 'DISTRIBUTOR_WAIT_ENERGY';
    else creep.memory.task = 'DISTRIBUTOR_WAIT_DEMAND';
    if (storage) movement.move(creep, storage.pos, 2, block);
    return;
  }
  const source = colony.sources.find(s => s.id === creep.memory.sourceId);
  if (!source) { creep.memory.task = 'HAUL_SOURCE_MISSING'; return; }
  if (!creep.memory.working) {
    const drops=colony.room.find(FIND_DROPPED_RESOURCES).filter(d=>d.resourceType===RESOURCE_ENERGY);
    const containers=colony.structures.filter(/** @returns {s is StructureContainer} */ s=>
      s.structureType===STRUCTURE_CONTAINER && s.pos.inRangeTo(source,2));
    const claim=adjacentPickups(colony,source,drops,containers,reservations,work)?.get(creep.name);
    const jobs=claim ? [claim] : pickups(creep,source,drops,containers,reservations,work);
    for (const job of jobs) {
      const {target,amount,key}=job;
      if (!claim && travel.blocked(creep,work,target.id)) continue;
      const container='structureType' in target;
      creep.memory.task=container ? 'HAUL_WITHDRAW' : 'HAUL_PICKUP';
      const result=container ? creep.withdraw(target,RESOURCE_ENERGY,amount) : creep.pickup(target);
      creep.memory.lastAction=result;
      const reserved=reservations.get(key) || 0;
      if (!cargo.commit(work,creep,'COLLECT',target,amount,result,()=>movement.move(creep,target.pos,1,block))) {
        if (claim) {
          if (reserved>amount) reservations.set(key,reserved-amount);
          else reservations.delete(key);
        }
        continue;
      }
      if (!claim) reservations.set(key,reserved+amount);
      return;
    }
    if (!energy && !suppliesStorage(colony, creep) && withdrawForDemand(creep, colony, block, reservations, work)) return;
    if (energy > 0) creep.memory.working = true; // Deliver partial loads rather than wait on an empty source.
    else {
      creep.memory.task = 'WAIT_MINER_OUTPUT';
      waitForOutput(creep,colony,source,block,reservations);
      return;
    }
  }
  return deliver(creep, colony, block, reservations, suppliesStorage(colony, creep), work);
}

/** An idle spawn can use a refill immediately. Other carriers may already cover the missing energy.
 * @param {ColonySnapshot} colony @param {Map<string,number>} reservations */
function needsSpawnRefill(colony,reservations){
  if(colony.room.energyAvailable>=colony.room.energyCapacityAvailable || !colony.spawns.some(s=>!s.spawning))return false;
  return colony.structures.some(s=>(s.structureType===STRUCTURE_SPAWN || s.structureType===STRUCTURE_EXTENSION) &&
    s.my && s.isActive?.()!==false && s.store.getFreeCapacity(RESOURCE_ENERGY)>(reservations.get(s.id)||0));
}

/** @param {Creep} creep @param {ColonySnapshot} colony @param {BlockBounds} block @param {Map<string,number>} reservations
 * @param {boolean} [bankFirst] @param {WorkerTurn} [work] */
function deliver(creep, colony, block, reservations, bankFirst = false, work = {}) {
  if (work.assignments?.taken(creep.name)) return;
  const saved=work.assignments?.current(creep.name);
  const emergency=colony.hostiles.length || colony.controller.ticksToDowngrade<config.downgradeUrgency;
  const incoming=inbound(creep,colony,reservations,work);
  const energy = creep.store.getUsedCapacity(RESOURCE_ENERGY);
  const plan = construction.assignment(colony);
  const board=requests(colony,plan);
  /** @type {Array<StructureSpawn | StructureExtension | StructureTower | StructureLink | StructureStorage | Creep>} */
  const targets = recipients(colony,creep,reservations,plan,board,incoming);
  const storage = ownedStorage(colony);
  if (storage && creep.memory.role !== 'distributor') {
    if (bankFirst) targets.unshift(storage);
    else targets.push(storage);
  }
  const available = (/** @type {typeof targets[number]} */ t) => {
    const needed=board.need.get(t.id) ?? deliveryNeed(t,colony,plan.builders);
    return needed>0 ? needed-incoming(t.id) : 0;
  };
  if(creep.memory.role==='remoteHauler' && !storage && !colony.hostiles.length &&
      colony.controller.ticksToDowngrade>=config.downgradeUrgency &&
      !needsSpawnRefill(colony,reservations) &&
      !colony.structures.some(s=>s.structureType===STRUCTURE_TOWER && s.my && s.store.energy<500)){
    const consumers=plan.workers;
    const buffer=colony.structures.find(s=>s.structureType===STRUCTURE_CONTAINER &&
      consumers.some(c=>c.pos.inRangeTo(s,3)) && !travel.blocked(creep,work,s.id) && s.store.getFreeCapacity(RESOURCE_ENERGY)-incoming(s.id)>=energy);
    if(buffer?.structureType===STRUCTURE_CONTAINER){
      creep.memory.task='REMOTE_BUFFER_DEPOSIT';
      creep.memory.lastAction=creep.transfer(buffer,RESOURCE_ENERGY,energy);
      if(cargo.commit(work,creep,'DELIVER',buffer,energy,creep.memory.lastAction,()=>movement.move(creep,buffer.pos,1,block)))
        reservations.set(buffer.id,(reservations.get(buffer.id)||0)+energy);
      return;
    }
    // A full load should reach the nearest useful bulk receiver before distant partial top-ups.
    targets.sort((a,b)=>Math.min(energy,available(b))-
      Math.min(energy,available(a)) ||
      creep.pos.getRangeTo(a)-creep.pos.getRangeTo(b));
  }
  // Retain a peer within its priority class. Combat ordering, protected
  // controller service and bank-first routing remain live decisions.
  const eligible = (/** @type {typeof targets[number]} */ t) =>
    available(t)>0 && !travel.blocked(creep,work,t.id) &&
    (!('structureType' in t) || t.isActive?.()!==false);
  let target = targets.find(eligible);
  if (target && !emergency && saved?.type==='DELIVER' && saved.target!==target.id) {
    const peer=targets.find(t=>t.id===saved.target);
    if (peer && eligible(peer) && (('structureType' in target && 'structureType' in peer &&
        target.structureType===peer.structureType) ||
        ('body' in target && 'body' in peer && !plan.focused))) target=peer;
  }
  if (!target) {
    creep.memory.task = creep.memory.role === 'distributor' ? 'DISTRIBUTOR_WAIT_DEMAND' : 'WAIT_ENERGY_DEMAND';
    const source=colony.sources.find(s=>s.id===creep.memory.sourceId);
    if (creep.memory.role==='hauler' && source && creep.pos.inRangeTo(source,2))
      waitForOutput(creep,colony,source,block,reservations);
    return;
  }
  const amount = Math.min(energy, available(target));
  creep.memory.task = target === colony.room.storage ? 'HAUL_STORAGE_DEPOSIT' :
    (creep.memory.role === 'distributor' ? 'DISTRIBUTE_DELIVER' : 'HAUL_DELIVER');
  creep.memory.lastAction = creep.transfer(target, RESOURCE_ENERGY, amount);
  if (cargo.commit(work,creep,'DELIVER',target,amount,creep.memory.lastAction,
      ()=>movement.move(creep, target.pos, 1, block)))
    reservations.set(target.id, (reservations.get(target.id) || 0) + amount);
}
module.exports = { run, deliver, defenseSupplies };
