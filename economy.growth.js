'use strict';

const economics = require('economy.budget');
const territory = require('territory.policy');
const ranking = require('operations.ranking');

/** @param {ColonyRecord} record */
function flows(record) {
  return record.tradeFlows ||= {energyIn:0,energyOut:0,transferFees:0,marketFees:0,creditsSpent:0,creditsEarned:0,groundIn:0,groundOut:0};
}

/** Completed deliveries alone can finance other work. A newly started mine still incurs crew costs.
 * @param {RemoteOperation} op */
function measuredNet(op) {
  return Math.max(0,op.deliverySample?.rate ?? 0) - economics.remoteCosts(op);
}

/** @param {ColonyRecord} record */
const bridgeReserve=require('economy.funding').bridge;

/** @param {ColonyRecord} record @param {number} [stored] */
function target(record,stored) {
  const funding=require('economy.funding');
  return funding.protectedCash(record,'forward',stored);
}

/** @param {ColonyRecord} record */
function importTarget(record){return target(record)+(record.forwardReserve || 0);}

/** Operating balance after the loads promised to other rooms.
 * @param {ColonyRecord} record */
function uncommittedIncome(record){
  return (record.growth?.balance || 0)-(record.exportDemand || 0)-(record.forwardReserve || 0)/ENERGY_REGEN_TIME;
}

/** @param {Room} room @param {BotMemory} memory */
function frontier(room,memory) {
  return Object.values(Game.map.describeExits(room.name) || {}).filter(name=>
    territory.contains(name,memory.block) && !Game.rooms[name]?.controller?.my);
}

/** Industry crews and relief carriers draw their replacement energy from their home even
 * when travelling. Remote and claim crews have separate funding.
 * @param {ColonySnapshot} colony */
function replacementRate(colony){
  const support=Object.values(Game.creeps).filter(c=>c.memory.home===colony.room.name &&
    (c.memory.role==='industryHauler' || c.memory.role==='mineralMiner' || c.memory.role==='reliefCarrier'));
  const crew=colony.workers.concat(support);
  return crew.reduce((sum,c)=>sum+c.body.reduce((cost,b)=>cost+BODYPART_COST[b.type],0),0)/CREEP_LIFE_TIME;
}

/** Forecast one source cycle of local development. Transfers change physical stocks, never production.
 * @param {ColonySnapshot} colony @param {ColonyRecord} record @param {BotMemory} memory */
function update(colony,record,memory) {
  const actor=record.groundActor;
  if(actor?.tick===Game.time-1 && memory.colonies[actor.home]){
    for(const e of colony.room.getEventLog()){
      if(e.event===EVENT_TRANSFER && e.objectId===actor.id && e.data.resourceType===RESOURCE_ENERGY){
        flows(record).groundIn+=e.data.amount;
        flows(memory.colonies[actor.home]).groundOut+=e.data.amount;
      }
    }
  }
  const carrier=record.relief && Game.creeps[record.relief.worker];
  if(carrier?.memory.role==='reliefCarrier' && carrier.memory.home && carrier.memory.targetRoom===colony.room.name)
    record.groundActor={id:carrier.id,home:carrier.memory.home,tick:Game.time};
  else delete record.groundActor;
  const bridge=record.incomeBridge;
  const window=record.economy?.lastWindow;
  if (!window || window.ticks<ENERGY_REGEN_TIME) {delete record.growth;return;}
  const room=colony.room;
  const remoteNet=ranking.operations(record).filter(op=>!op.retiring).reduce((sum,op)=>
    sum+(op.reason==='ACTIVE' ? measuredNet(op) : 0),0);
  const local=window.harvested/window.ticks;
  const replacements=replacementRate(colony);
  const upgrading=Math.max(1,window.upgradeEnergy/window.ticks);
  const building=Math.max(colony.sites.length ? BUILD_POWER : 0,(window.workSpent || 0)/window.ticks);
  const totalFees=(record.tradeFlows?.transferFees || 0)+(record.tradeFlows?.marketFees || 0);
  const sample=record.feeSample;
  const sampled=!sample || Game.time-sample.tick>=ENERGY_REGEN_TIME;
  if(sampled){
    const f=record.tradeFlows;
    const transfers=f ? f.energyIn+f.groundIn-f.energyOut-f.groundOut : 0;
    record.feeSample={tick:Game.time,total:totalFees,transfers,
      rate:sample ? (totalFees-sample.total)/(Game.time-sample.tick) : 0,
      netTransfers:sample?.transfers!==undefined ? (transfers-sample.transfers)/(Game.time-sample.tick) : 0};
  }
  const spending=replacements+upgrading+building+(window.towerRefill || 0)/window.ticks+(record.feeSample?.rate || 0);
  const balance=local+remoteNet-spending;
  const floor=record.budget?.reserveFloor || 0;
  if(bridge?.until!==undefined && bridge.until<=Game.time && sampled && sample){
    // Delivered exports are already deducted from the observed transfer balance.
    const funded=balance+(record.feeSample?.netTransfers || 0)>=0 && (room.storage?.store.energy || 0)>=floor;
    bridge.coveredWindows=funded ? (bridge.coveredWindows || 0)+1 : 0;
    if(bridge.coveredWindows>=2)delete record.incomeBridge;
  }
  const neighbors=frontier(room,memory);
  // Keep a spawn refill plus one work window, or the next approved industry project's escrow.
  const growthBuffer=room.energyCapacityAvailable+Math.ceil(ENERGY_REGEN_TIME*(upgrading+building+Math.max(0,-balance)));
  const startup=!record.investment && neighbors.length && record.budget?.pressure==='grow' ? Math.max(2000,room.energyCapacityAvailable*2) : 0;
  const extra=Math.max(growthBuffer,startup,(record.industryProject?.requiredStorage || 0)-floor);
  const funding=require('economy.funding');
  const goal=funding.protectedCash(record)+Math.max(0,extra-funding.project(record))-
    (record.claimReserve ? Math.max(0,(record.growth?.extra || 0)-funding.project(record)) : 0);
  const liquid=(room.storage?.store.energy || 0)+(room.terminal?.store.energy || 0);
  record.growth={local,remoteNet,spending,balance,extra,target:goal,frontier:neighbors.length,
    importNeed:room.storage ? Math.max(0,goal-liquid) : Math.max(0,Math.ceil(-balance*ENERGY_REGEN_TIME)),
    exportable:room.storage ? Math.max(0,liquid-goal) : 0};
}

/** Assign each projected import stream to a single frontier. Multiple receivers share that frontier's capacity.
 * Run periodically after every colony has reported its economy.
 * @param {ColonySnapshot[]} colonies @param {BotMemory} memory */
function assign(colonies,memory) {
  if(Game.time%100!==0 || !require('core.runtime').optionalWorkAllowed())return;
  const previous=new Map(colonies.map(({room})=>[room.name,memory.colonies[room.name].forwardReserve || 0]));
  for(const {room} of colonies){
    const record=memory.colonies[room.name];
    delete record.forwardCash;
    record.exportDemand=0;record.forwardReserve=0;delete record.groundHub;
  }
  // Stock the last ground leg at an owned storage hub. Only this hub budgets that load.
  for(const dest of colonies){
    const child=memory.colonies[dest.room.name], need=child.growth?.importNeed;
    if(dest.room.storage || !need || dest.hostiles.length)continue;
    const exits=Object.values(Game.map.describeExits(dest.room.name)||{});
    const endpoint=require('colony.relief').receiver(dest.room,new Map()) || dest.spawns[0];
    if(!endpoint)continue;
    const neighbors=colonies.filter(c=>exits.includes(c.room.name) && !c.hostiles.length && c.room.storage?.isActive() &&
      c.spawns.length && memory.colonies[c.room.name].budget &&
      require('defense.movement').path(c.room.storage.pos,endpoint.pos,1,memory,c.controller.owner?.username || ''));
    const available=(/** @type {ColonySnapshot} */ c)=>(c.room.storage?.store.energy || 0)-importTarget(memory.colonies[c.room.name]);
    neighbors.sort((a,b)=>available(b)-available(a)||a.room.name.localeCompare(b.room.name));
    const hub=neighbors.find(c=>c.room.name===child.relief?.sponsor && Game.creeps[child.relief.worker]) || neighbors[0];
    if(hub){
      child.groundHub=hub.room.name;
      const origin=memory.colonies[hub.room.name];
      const loaded=require('industry.terminal').incomingRelief(child,dest.room)?.energy || 0;
      let reserve=Math.max(0,Math.min(need,2*600)-loaded);
      if(origin.investment || origin.replacementReserve){
        const free=(hub.room.storage?.store.energy || 0)-importTarget(origin);
        const retained=(previous.get(hub.room.name) || 0)-(origin.forwardReserve || 0);
        reserve=Math.min(reserve,Math.max(0,free,retained));
      }
      child.forwardCash=reserve;
      origin.forwardReserve=(origin.forwardReserve || 0)+reserve;
    }
  }
  const eligible=colonies.filter(c=>{
    if(c.hostiles.length || !c.room.storage?.isActive() || c.room.energyCapacityAvailable<750 || !c.spawns.length)return false;
    return frontier(c.room,memory).some(n=>{
      const sponsor=ranking.sponsor(memory,n);
      return (!sponsor || sponsor===c.room.name) && require('territory.intel').scoutDestination(memory.intel[n],c.controller.owner?.username || '');
    });
  });
  for(const dest of colonies){
    const child=memory.colonies[dest.room.name], report=child.growth;
    delete child.supplyHome;
    if(!report || dest.hostiles.length || !dest.room.storage)continue;
    const missing=importTarget(child)-dest.room.storage.store.energy-(dest.room.terminal?.store.energy || 0);
    if(missing<=0)continue;
    const rate=Math.max(-report.balance,Math.min(missing/CREEP_LIFE_TIME,10));
    const possible=eligible.filter(c=>{
      const origin=memory.colonies[c.room.name];
      if(c===dest || !origin.growth?.frontier || !c.room.storage?.my || c.hostiles.length)return false;
      if(c.room.terminal?.isActive() && dest.room.terminal?.isActive())
        return require('industry.terminal').connected(c.room.name,dest.room.name);
      return Object.values(Game.map.describeExits(c.room.name)||{}).includes(dest.room.name);
    });
    const spare=(/** @type {ColonySnapshot} */ c)=>{
      const r=memory.colonies[c.room.name];
      return (r.growth?.balance || 0)+(r.growth?.exportable || 0)/CREEP_LIFE_TIME-(r.exportDemand || 0);
    };
    possible.sort((a,b)=>spare(b)-spare(a)||a.room.name.localeCompare(b.room.name));
    const supplier=possible[0];
    if(supplier){
      child.supplyHome=supplier.room.name;
      const origin=memory.colonies[supplier.room.name];
      origin.exportDemand=(origin.exportDemand || 0)+rate;
    }
  }
  return true;
}

/** Funding needed by the current owner of a remote route when it becomes a colony.
 * @param {ColonyRecord} record @param {string} room */
function displaced(record,room) {
  return ranking.operations(record).filter(op=>!op.retiring && op.room===room).reduce((sum,op)=>
    sum+Math.max(0,economics.remoteNet(op),
      op.lastProductive && Game.time-op.lastProductive.tick<=CREEP_LIFE_TIME ? op.lastProductive.rate-economics.remoteCosts(op) : 0),0);
}

module.exports={replacementRate,uncommittedIncome,importTarget,flows,update,assign,frontier,measuredNet,target,displaced,bridgeReserve};
