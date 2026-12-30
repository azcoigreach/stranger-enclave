'use strict';

const config=require('core.config');
const growth=require('economy.growth');
const version=require('version');

/** Read the settled ledger once per completed creep lifetime. Route costs
 * are a subset of spawnEnergy, so remove them before pricing local labor.
 * @param {ColonySnapshot} colony @param {ColonyRecord} record @param {number} base */
function sample(colony,record,base){
  const ledger=Memory.enclave?.observation, window=ledger?.previous;
  const row=window?.rooms[colony.room.name], level=colony.controller.level;
  if(!ledger || !window || window.version!==version || ledger.current.version!==version ||
      window.to+1!==ledger.current.from || ledger.current.to!==Game.time-1 ||
      window.ticks!==CREEP_LIFE_TIME || !row || row.ticks!==window.ticks ||
      row.lastSeen!==window.to || row.level!==level || row.storageIntervals<row.ticks-1){
    delete record.upgradePlan;
    return;
  }
  const prior=record.upgradePlan;
  if(prior?.to===window.to && prior.level===level && prior.base===base)return prior;
  const ticks=row.ticks,f=row.flows;
  let delivered=0,crew=0;
  for(const route of Object.values(row.routes)){
    delivered+=route.delivered;
    crew+=route.crewEnergy+route.reservationEnergy;
  }
  const remote=(delivered-crew)/ticks;
  const imports=(f.terminalIn+f.groundIn)/ticks;
  const replacement=Math.max(growth.replacementRate(colony),(f.spawnEnergy-crew)/ticks);
  const upkeep=(f.buildEnergy+f.repairEnergy+f.towerEnergy+f.linkLoss+f.transferFees+f.marketFees)/ticks;
  const exports=(f.terminalOut+f.groundOut+f.externalOut+f.sold)/ticks;
  const used=f.upgradeEnergy/ticks;
  // Storage gains never qualify as income. A falling bank limits expansion
  // even when the flow ledger looks healthy. Probe at most one more body.
  // The bank trend already reflects paid exports. Deduct them only from gross flows.
  const net=f.localHarvest/ticks+remote+imports-replacement-upkeep-exports;
  const ceiling=Math.min(net,used+row.storageDelta/row.storageIntervals,used+config.maxWorkerUnits);
  const surplus=Math.max(0,Math.min(ceiling-base,Math.max(0,remote)+imports));
  const staffed=colony.workers.reduce((n,c)=>n+(c.memory.role==='bootstrap'?c.getActiveBodyparts(WORK):0),0);
  const paid=Math.min(surplus,Math.max(0,staffed-base));
  const extra=Math.floor(paid+(surplus-paid)/(1+200/CREEP_LIFE_TIME));
  const previous=prior && prior.to+1===window.from && prior.level===level && prior.base===base ? prior : undefined;
  // Require the same income stream in two distinct windows. One missed
  // shipment holds the existing crew, two low windows retire its surplus.
  const repeat=previous ? Math.max(0,Math.min(previous.remote,remote))+Math.min(previous.imports,imports) : 0;
  const proven=previous ? Math.min(previous.extra,extra,Math.floor(repeat/(1+200/CREEP_LIFE_TIME))) : 0;
  const held=previous ? Math.min(previous.supported,Math.max(previous.extra,extra)) : 0;
  return record.upgradePlan={to:window.to,level,base,remote,imports,used,exports,upkeep,extra,supported:Math.max(held,proven)};
}

/** @param {ColonySnapshot} colony @param {ColonyRecord} record @param {EconomyDemand} desired */
function plan(colony,record,desired){
  const level=colony.controller.level;
  if(level<6)return desired;
  const bank=colony.room.storage,budget=record.budget;
  const focused=require('economy.construction').assignment(colony).focused;
  const limit=level===8 && !focused ? 15 : Infinity;
  const base=Math.min(limit,desired.workerWork);
  const local={...desired,workerWork:base,localWorkerWork:base};
  if(!budget || !bank?.my || !bank.isActive() || base>=limit){
    delete record.upgradePlan;
    return local;
  }
  const history=sample(colony,record,base);
  if(!history?.supported || focused || colony.hostiles.length || record.industryProject ||
      colony.controller.ticksToDowngrade<config.downgradeUrgency ||
      bank.store.energy<growth.importTarget(record)+600)return local;
  const committed=(record.exportDemand || 0)+(record.forwardReserve || 0)/ENERGY_REGEN_TIME;
  const obligations=Math.max(0,committed-history.exports)+budget.reserveRecovery+
    Math.max(0,budget.spending-history.upkeep);
  const spawn=Math.floor((config.maxSpawnUtilization-(budget.measuredSpawnLoad || 0))*
    colony.spawns.length*CREEP_LIFE_TIME/(3*CREEP_SPAWN_TIME));
  const extra=Math.min(spawn,Math.floor(history.supported-obligations));
  if(extra<=0)return local;
  const slots=require('economy.stations').layout(colony).capacity;
  const workerWork=Math.min(limit,base+extra,slots*config.maxWorkerUnits);
  return workerWork>base ? {...local,workerWork,workerSlots:slots} : local;
}
module.exports={plan};
