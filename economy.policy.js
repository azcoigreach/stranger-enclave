'use strict';

const config = require('core.config');
const budget = require('economy.budget');
const growth = require('economy.growth');
const {operations, income} = require('operations.ranking');
const intel = require('territory.intel');
const territory = require('territory.policy');

// This module runs only for a console report. All accumulators belong to that call.
/** @param {BotMemory} memory */
function sponsors(memory) {
  /** @type {Map<string,string>} */ const owners = new Map();
  for (const home of Object.keys(memory.colonies).sort()) {
    if (!Game.rooms[home]?.controller?.my) continue;
    for (const op of operations(memory.colonies[home])) {
      if (!owners.has(op.room)) owners.set(op.room,home);
    }
  }
  return owners;
}

/** Pool settled quantities before dividing, including expenses on retired routes.
 * @param {BotMemory} memory @param {string} home */
function measurements(memory,home) {
  const ledger = memory.observation;
  const windows = [ledger?.current,ledger?.previous];
  let ticks=0, local=0, delivered=0, crew=0, spending=0;
  /** @type {Map<string,{ticks:number,net:number}>} */ const routes = new Map();
  for (const w of windows) {
    const row = w?.rooms[home];
    if (!row?.ticks) continue;
    ticks += row.ticks;
    const f = row.flows;
    local += f.localHarvest;
    spending += f.spawnEnergy+f.upgradeEnergy+f.buildEnergy+f.repairEnergy+f.towerEnergy+
      f.linkLoss+f.transferFees+f.marketFees;
    for (const [id,r] of Object.entries(row.routes)) {
      const cost = r.crewEnergy+r.reservationEnergy;
      delivered += r.delivered;
      crew += cost;
      const total = routes.get(id) || {ticks:0,net:0};
      total.ticks += row.ticks;
      total.net += r.delivered-cost;
      routes.set(id,total);
    }
  }
  return {ticks, local:ticks ? local/ticks : null, remote:ticks ? delivered/ticks : null,
    remoteNet:ticks ? (delivered-crew)/ticks : null, expenses:ticks ? (spending-crew)/ticks : null, routes};
}

/** Reuse complete surveys. A fresh safe but unsurveyed source is only confirmed
 * when we can check its path; unknown territory never creates affordable supply.
 * @param {Room} room @param {ColonyRecord} rec @param {BotMemory} memory @param {Map<string,string>} owners */
function territorySupply(room,rec,memory,owners) {
  const ops = operations(rec).filter(op=>!op.retiring);
  const safe = new Set();
  const interrupted = new Set();
  /** @type {RemoteOperation[]} */ const candidates = [];
  let unknown = false;
  const anchor = room.storage?.my ? room.storage : Object.values(Game.spawns).find(s=>s.room.name===room.name);
  const survey = rec.expansion;
  for (const neighbor of Object.values(Game.map.describeExits(room.name)||{}).sort()) {
    if (!territory.contains(neighbor,memory.block) || Game.rooms[neighbor]?.controller?.my) continue;
    if (owners.has(neighbor) && owners.get(neighbor)!==room.name) continue;
    const info = memory.intel[neighbor];
    if (!info || Game.time-info.lastSeen>500) {
      unknown=true;
      for (const op of ops) if (op.room===neighbor) interrupted.add(op.sourceId);
      continue;
    }
    if (info.kind!=='controller' || info.owner) continue;
    if (!intel.safe(info,room.controller?.owner?.username || '')) {
      for (const op of ops) if (op.room===neighbor) interrupted.add(op.sourceId);
      continue;
    }
    const localOps=ops.filter(op=>op.room===neighbor);
    for (const op of localOps) {
      if (op.routeValid===false || ['NO_ECONOMIC_ROUTE','STALE_INTEL','UNSAFE_REMOTE','WAIT_HOME_CAPACITY'].includes(op.reason))
        interrupted.add(op.sourceId);
      else if (op.reason==='ACTIVE' && info.sources?.some(s=>s.id===op.sourceId && s.slots.length))
        safe.add(op.sourceId);
    }
    for (const source of info.sources || []) {
      if (!source.slots.length || localOps.some(op=>op.sourceId===source.id)) continue;
      const cached = survey?.surveyedAt!==undefined && Game.time-survey.surveyedAt<=500
        ? survey.ranking?.find(r=>r.room===neighbor && r.sourceId===source.id) : undefined;
      let travel = cached?.travel;
      if (!cached) {
        if (!Game.rooms[neighbor] || !anchor) { unknown=true; continue; }
        travel = require('movement.remote').distance(anchor.pos,new RoomPosition(source.x,source.y,neighbor),source.slots);
      }
      if (travel==null || travel>config.maxRemoteTravel) continue;
      const reserve = room.energyCapacityAvailable>=1300;
      const grossIncome = income(source,reserve);
      const carry = Math.ceil((2*travel+10)*grossIncome/CARRY_CAPACITY);
      candidates.push({room:neighbor,sourceId:source.id,travel,carry,reserve,grossIncome,
        reason:'SURVEYED',checked:Game.time,delivered:0,spawnEnergy:0});
    }
  }
  return {ops,safe,interrupted,candidates,unknown};
}

/** @param {RemoteOperation} op @param {{ticks:number,net:number}|undefined} measured */
function forecast(op,measured) {
  const rate = op.deliverySample?.rate ?? -1;
  if (rate<0) return op.reserve!==false ? config.reservedSourceNet : budget.remoteNet({...op,deliverySample:undefined,
    grossIncome:Math.min(op.grossIncome ?? Infinity,SOURCE_ENERGY_NEUTRAL_CAPACITY/ENERGY_REGEN_TIME)});
  if (rate===0 && (!op.lastProductive || Game.time-op.lastProductive.tick>CREEP_LIFE_TIME)) return -budget.remoteCosts(op);
  if (measured && measured.ticks>=500) return measured.net/measured.ticks;
  const recentRate=rate===0 ? op.lastProductive?.rate ?? 0 : rate;
  return recentRate-budget.remoteCosts(op);
}

/** Newly surveyed sources share one reservation per destination. Retained sources
 * are counted separately from newly affordable crews, whose cash and load accumulate.
 * @param {Room} room @param {ColonyRecord} rec @param {ReturnType<typeof territorySupply>} supply @param {BotMemory} memory */
function capacity(room,rec,supply,memory) {
  const spawns = Object.values(Game.spawns).filter(s=>s.room.name===room.name && s.my);
  const current = supply.ops.length;
  const sharing = new Set(supply.ops.filter(op=>op.reserve!==false && supply.safe.has(op.sourceId)).map(op=>op.room));
  const crewLoad = Object.values(Game.creeps).filter(c=>c.memory.home===room.name &&
    !['remoteMiner','remoteHauler','reserver'].includes(c.memory.role || '')).reduce((n,c)=>n+c.body.length*CREEP_SPAWN_TIME/(CREEP_LIFE_TIME-50),0);
  let load = Math.max(spawns.length*(rec.budget?.measuredSpawnLoad || 0),
    crewLoad+supply.ops.reduce((n,op)=>n+budget.remoteSpawnLoad(op),0));
  const floor = Math.max(rec.budget?.reserveFloor || 0,growth.importTarget(rec));
  let cash = Math.max(0,(room.storage?.store.energy || 0)-floor);
  let added=0, constraint='ACCESSIBLE_SOURCES';
  const memoryThreat=room.find(FIND_HOSTILE_CREEPS).some(require('defense.threat').armed);
  const reserve = room.energyCapacityAvailable>=1300;
  const candidates = supply.candidates.sort((a,b)=>a.travel-b.travel || a.sourceId.localeCompare(b.sourceId));
  for (const c of candidates) {
    if (memoryThreat) {constraint='HOME_THREAT';break;}
    if (!spawns.length || (room.controller?.level || 0)<3 || room.energyCapacityAvailable<750) {constraint='HOME_CAPACITY';break;}
    c.reservationShare=sharing.has(c.room) ? 0 : 1;
    const quote=require('economy.investment').quote(room,rec,memory,c,sharing.has(c.room));
    if (quote.constraint) {constraint=quote.constraint==='PAYBACK_TOO_LONG' ? quote.constraint : 'ROUTE_YIELD';continue;}
    const cost=quote.cost;
    const held=rec.investment?.sourceId===c.sourceId ? Math.min(rec.investment.remaining,
      Math.max(0,(room.storage?.store.energy || 0)-floor+rec.investment.remaining),
      require('economy.investment').progress(room,rec,rec.investment.remaining).available) : 0;
    const bootstrap=!room.storage && current+added===0;
    if (!bootstrap && cash+held<cost) {constraint='STARTUP_FUNDS';continue;}
    const increment=budget.remoteSpawnLoad(c);
    if (load+increment>spawns.length*config.maxSpawnUtilization) {constraint='SPAWN_CAPACITY';continue;}
    cash-=Math.max(0,cost-held);load+=increment;added++;
    if (reserve) sharing.add(c.room);
  }
  return {affordable:supply.safe.size+added,constraint};
}

/** A funded lane can be available before a load is due. Prefer an actionable
 * supplier over an earlier potential supplier. No allocation or dispatch here.
 * @param {Room} room @param {ColonyRecord} rec @param {BotMemory} memory */
function importSupplier(room,rec,memory) {
  const neighbors=Object.values(Game.map.describeExits(room.name)||{});
  const terminal=require('industry.terminal');
  const reservations=require('reporting.observation').currentReservations() ?? new Map();
  const carrier=rec.relief && Game.creeps[rec.relief.worker];
  const carrying=terminal.incomingRelief(rec,room);
  const reliefHome=carrying && carrier?.memory.home===rec.relief?.sponsor ? carrier?.memory.home : undefined;
  const pendingDestinations=new Set();
  let inbound=0;
  for (const colony of Object.values(memory.colonies)) {
    const shipment=colony.industry?.shipment;
    if (shipment) {
      pendingDestinations.add(shipment.destination);
      if (shipment.destination===room.name) inbound+=shipment.amount;
    }
  }
  const space=room.terminal?.isActive() ? terminal.receivingSpace(room,rec.industry,inbound) : 0;
  const request=space>0 ? terminal.reliefRequest(room,rec,room.find(FIND_HOSTILE_CREEPS).length>0,carrying?.energy || 0) : undefined;
  let waiting=null;
  for (const name of new Set([rec.supplyHome,rec.groundHub,reliefHome,...Object.keys(memory.colonies).sort()])) {
    if (!name || name===room.name) continue;
    const other=Game.rooms[name], donor=memory.colonies[name];
    if (!other?.controller?.my || !donor?.budget || !other.storage?.my || !other.storage.isActive() ||
        memory.defense?.rooms[name]?.mode==='evacuate' || memory.defense?.rooms[room.name]?.mode==='evacuate' ||
        other.find(FIND_HOSTILE_CREEPS).length) continue;
    const shipment=donor.industry?.shipment;
    const pending=shipment ? (shipment.resource===RESOURCE_ENERGY ? shipment.amount : 0)+
      (shipment.fee ?? Game.market.calcTransactionCost(shipment.amount,name,shipment.destination)) : 0;
    if (room.terminal?.isActive() && other.terminal?.isActive()) {
      if (!space || !terminal.connected(name,room.name)) continue;
      const spare=other.storage.store.energy+other.terminal.store.energy-pending-growth.importTarget(donor)-
        (reservations.get('pickup:'+other.storage.id) || 0);
      if (terminal.affordableAmount(Math.min(space,1000),true,spare,name,room.name)<=0) continue;
      const stock=require('industry.stock'), state=donor.industry;
      const available=state?.stock && state.demand ? terminal.surplus(other,state,RESOURCE_ENERGY,
        Math.max(0,stock.spendable(donor,other,reservations)),reservations) : 0;
      const amount=request && available>0 ? terminal.affordableAmount(Math.min(space,request.missing,1000,available),
        true,Math.min(spare,available),name,room.name) : 0;
      const busy=inbound>0 || pendingDestinations.has(name) || shipment || !terminal.ready(other.terminal,name) ||
        state?.haul && (state.haul.from===other.terminal.id || state.haul.to===other.terminal.id);
      const allowance=donor.industry?.staging?.destination===room.name || request?.priority===-3 ?
        Infinity : require('economy.supply').allowance(rec,name);
      if(!allowance)continue;
      if (amount>0 && !busy && rec.industry && room.storage?.isActive() && (room.controller?.level || 0)>=6 &&
          other.controller.level>=6 && other.storage.store.energy>=require('economy.funding').floor(donor) &&
          other.terminal.store.energy>=amount+Game.market.calcTransactionCost(amount,name,room.name)) {
        return {name,amount:Math.min(amount,allowance),constraint:null};
      }
      waiting ??= {name,amount:0,constraint:request ? 'TERMINAL_PENDING' : 'DELIVERY_THRESHOLD'};
      continue;
    }
    const assigned=name===rec.groundHub || name===reliefHome || (room.storage?.my && name===rec.supplyHome);
    if (!assigned || !neighbors.includes(name)) continue;
    const lane=require('colony.relief').groundCapacity(other,room,memory,reservations);
    if (!lane || lane.energy<=pending ||
        !require('defense.movement').path(lane.bank.pos,lane.dest.pos,1,memory,other.controller.owner?.username || '')) continue;
    if (reliefHome && (name!==reliefHome || (carrying?.getUsedCapacity() || 0)>0)) {
      waiting ??= {name,amount:0,constraint:'RELIEF_ASSIGNED'};
    } else if (lane.amount>0) {
      return {name,amount:Math.min(lane.amount,lane.energy-pending),constraint:null};
    } else {
      waiting ??= {name,amount:0,constraint:'DELIVERY_THRESHOLD'};
    }
  }
  return waiting;
}

/** @param {string} name @param {BotMemory} memory @param {Map<string,string>} [owners] */
function roomPolicy(name,memory,owners) {
  const room=Game.rooms[name], rec=memory.colonies[name];
  if (!room?.controller?.my || !rec) return null;
  const level=room.controller.level, observed=measurements(memory,name);
  const supply=territorySupply(room,rec,memory,owners || sponsors(memory));
  const frontier=!!(supply.safe.size || supply.candidates.length);
  const roles=[];
  if (level<8) roles.push('developing');
  if (frontier) roles.push('frontier');
  else if (!supply.unknown && !supply.interrupted.size) roles.push('interior');
  const committedExports=(rec.exportDemand || 0)+(rec.forwardReserve || 0)/ENERGY_REGEN_TIME;
  if (committedExports>0 && room.storage?.my && room.storage.isActive()) roles.push('distributionHub');
  const reachable=room.find(FIND_SOURCES).filter(s=>rec.routes?.[s.id]?.reachable!==false &&
    (rec.miningSources?.[s.id]?.slots ?? memory.intel[name]?.sources?.find(i=>i.id===s.id)?.slots.length ?? 0)>0);
  const reachableLocalIncome=reachable.reduce((n,s)=>n+s.energyCapacity/ENERGY_REGEN_TIME,0);
  const reserveRecovery=room.storage && rec.budget
    ? Math.max(0,(rec.budget.reserveTarget ?? rec.budget.reserveFloor)-room.storage.store.energy)/config.reserveRecoveryTicks : 0;
  const construction=room.find(FIND_MY_CONSTRUCTION_SITES).length>0;
  // A small stock dip at RCL8 creates only its recovery rate. The full
  // development hypothesis requires a continuing outlet for the surplus.
  const useful=level<8 || committedExports>0 || construction || !!rec.industryProject;
  const rclSourceObjective=config.growthRemoteObjectives[level];
  const developmentObjective=useful ? 2*SOURCE_ENERGY_CAPACITY/ENERGY_REGEN_TIME+rclSourceObjective*config.reservedSourceNet : 0;
  const operatingExpenses=observed.expenses;
  // Measured spending already includes construction and upgrading. The larger
  // of the objectives funds development without charging observed work twice.
  const desiredIncome=Math.max(developmentObjective,operatingExpenses ?? rec.growth?.spending ?? 0)+reserveRecovery+committedExports;
  const observedIncome=observed.local!==null && observed.remote!==null ? observed.local+observed.remote : null;
  const netProduction=observed.local!==null && observed.remoteNet!==null ? observed.local+observed.remoteNet : null;
  const availableIncome=netProduction!==null && operatingExpenses!==null ? netProduction-operatingExpenses-committedExports : null;
  const incomeShortfall=netProduction===null ? null : Math.max(0,desiredIncome-netProduction);
  const reserve=room.energyCapacityAvailable>=1300;
  const measuredYields=[];
  let projectedRemoteIncome=0, sizingIncome=0, sizedSources=0, starting=false, impaired=false;
  for (const op of supply.ops) {
    const active=supply.safe.has(op.sourceId);
    if (!active && !supply.interrupted.has(op.sourceId)) continue;
    const net=forecast(op,observed.routes.get(op.sourceId));
    sizedSources++;
    sizingIncome+=Math.max(0,net);
    if (active) projectedRemoteIncome+=net;
    if (!active) impaired=true;
    else if ((op.deliverySample?.rate ?? -1)<0) starting=true;
    else if (net<config.minimumRemoteNet && growth.measuredNet(op)<config.minimumRemoteNet) impaired=true;
    if ((op.deliverySample?.rate ?? -1)>=0 && (op.reserve!==false)===reserve) measuredYields.push(net);
  }
  // Missing neutral prospects use a 50-tile haul at neutral regeneration.
  const neutralGross=SOURCE_ENERGY_NEUTRAL_CAPACITY/ENERGY_REGEN_TIME;
  const neutralTravel=supply.candidates.reduce((best,c)=>Math.min(best,c.travel),Infinity);
  const travel=Number.isFinite(neutralTravel) ? neutralTravel : 50;
  const neutralCosts=budget.costBreakdown({travel,carry:Math.ceil((2*travel+10)*neutralGross/CARRY_CAPACITY),reserve:false});
  // Additional mines must clear the economic minimum. Keep weak observations
  // in the average so crossing that cutoff never restores the startup estimate.
  const unit=measuredYields.length ? Math.max(config.minimumRemoteNet,measuredYields.reduce((a,b)=>a+b,0)/measuredYields.length) :
    reserve ? config.reservedSourceNet : neutralGross-neutralCosts.mining-neutralCosts.hauling;
  const required=Math.max(0,desiredIncome-reachableLocalIncome);
  const current=supply.ops.length;
  const desired=level<3 || unit<=0 || roles.includes('interior') ? 0 : required>sizingIncome && sizedSources
    ? sizedSources+Math.ceil((required-sizingIncome)/unit) : Math.ceil(required/unit);
  const {affordable,constraint}=capacity(room,rec,supply,memory);
  let action='MAINTAIN',limit='TARGET_MET',explanation='Current income covers the useful production target.';
  let supplier=null;
  if (observed.ticks<ENERGY_REGEN_TIME) {
    action='OBSERVE';limit='SHORT_WINDOW';explanation='Wait for a source regeneration cycle of settled production.';
  } else if (impaired && (incomeShortfall || 0)>0) {
    action='RESTORE_ROUTE';
    const failedPath=supply.ops.some(op=>supply.interrupted.has(op.sourceId) && (op.routeValid===false || op.reason==='NO_ECONOMIC_ROUTE'));
    limit=failedPath ? 'NO_ECONOMIC_ROUTE' : 'ROUTE_INTERRUPTED_OR_LOW_YIELD';
    explanation=failedPath ? 'Restore the established mine’s economic route before counting its forecast income.' :
      'Reassess the existing crew and its safe delivery path before financing another source.';
  } else if (starting && (incomeShortfall || 0)>0) {
    action='OBSERVE_STARTUP';limit='FIRST_DELIVERY_SAMPLE';explanation='Allow the existing crew a delivery cycle before sizing another mine.';
  } else if ((incomeShortfall || 0)>0) {
    if (level<3 || ((observed.local ?? 0)<0.8*reachableLocalIncome && !(roles.includes('interior') && required>0))) {
      action='DEVELOP_LOCAL';limit='LOCAL_THROUGHPUT';explanation='Improve harvesting and transport at reachable home sources.';
    } else if (!frontier && supply.unknown) {
      action='VERIFY_ACCESS';limit='UNVERIFIED_TERRITORY';explanation='Fresh intelligence and a complete route are needed to establish mining access.';
    } else if (desired>current && affordable>current) {
      action='EXPAND_MINING';limit='PRODUCTION_SHORTFALL';explanation='A surveyed source fits the estimated cash and spawn headroom.';
    } else if (frontier && desired>current && constraint!=='ACCESSIBLE_SOURCES') {
      action='WAIT_FOR_CAPACITY';limit=constraint;explanation='The income objective exceeds the additional mine capacity currently affordable.';
    } else if (required>Math.max(0,projectedRemoteIncome)) {
      supplier=importSupplier(room,rec,memory);
      if (!supplier) {
        action='SEEK_SUPPLIER';limit='NO_FUNDED_IMPORT_ROUTE';explanation='No funded delivery route with receiving capacity is confirmed.';
      } else if (supplier.amount>0) {
        action='REQUEST_IMPORT';limit='LOCAL_TERRITORY';explanation='A funded delivery route can serve the current energy request.';
      } else {
        action='WAIT_FOR_IMPORT';limit=supplier.constraint || 'DELIVERY_THRESHOLD';
        explanation=limit==='DELIVERY_THRESHOLD' ? 'A supplier is available when the stock shortfall reaches the delivery threshold.' :
          'A supplier is available after the current delivery or terminal work clears.';
      }
    } else {
      action='MONITOR_DELIVERIES';limit='PROJECTED_INCOME';explanation='Existing production capacity can cover the objective once deliveries settle.';
    }
  }
  const funding=require('economy.funding'), protectedEnergy=funding.protectedCash(rec);

  const startup=rec.investment;
  const investment=startup ? {...startup,...require('economy.investment').progress(room,rec,startup.remaining)} : null;
  const sustainableObjective=observedIncome===null ? null : Math.min(
    desiredIncome-reserveRecovery+(rec.budget?.recovery?.planned || 0),
    observedIncome+(investment?.decision==='FUNDED' && !investment.gap && !supply.ops.some(o=>o.sourceId===investment.sourceId && o.delivered>0) ? investment.net : 0));
  return {mode:'shadow',theoreticalIncome:desiredIncome,sustainableObjective,
    reserves:{emergency:rec.budget?.baseFloor ?? rec.budget?.reserveFloor ?? 0,strategic:rec.budget?.reserveTarget ?? 0,
      claim:rec.claimReserve || 0,campaign:rec.campaignReserve || 0,bridge:funding.bridge(rec),
      industry:funding.project(rec),forward:rec.forwardReserve || 0,productiveReplacement:rec.replacementReserve || 0,
      startup:investment?.remaining || 0,held:Math.min(investment?.remaining || 0,investment?.available || 0),
      uncommitted:Math.max(0,(room.storage?.store.energy || 0)-protectedEnergy)},
    recovery:rec.budget?.recovery ?? null,investment,roles,observationTicks:observed.ticks,actualLocalProduction:observed.local,actualRemoteProduction:observed.remote,
    observedIncome,observedRemoteNet:observed.remoteNet,projectedRemoteIncome,projectedIncome:reachableLocalIncome+projectedRemoteIncome,
    reachableLocalIncome,operatingExpenses,committedExports,availableIncome,developmentObjective,reserveRecovery,
    desiredIncome,incomeShortfall,rclSourceObjective,sourceEquivalentYield:unit,currentRemoteSources:current,
    desiredRemoteSources:desired,affordableRemoteSources:affordable,operationalTarget:rec.budget?.remoteTarget ?? 1,
    territoryStatus:frontier ? 'confirmed' : supply.interrupted.size ? 'interrupted' : supply.unknown ? 'unverified' : 'enclosed',
    recommendedAction:action,limitingConstraint:limit,explanation,importSupplier:supplier?.name ?? null,importAmount:supplier?.amount ?? 0};
}

/** @param {BotMemory} memory */
function summary(memory) {
  const owners=sponsors(memory);
  const result={mode:'shadow',rooms:0,measuredRooms:0,actualProduction:0,desiredIncome:0,incomeShortfall:0,
    committedExports:0,availableIncome:0,investmentHeld:0,investmentShortfall:0,sustainableRecovery:0,actions:/** @type {Record<string,number>} */ ({})};
  for (const name of Object.keys(memory.colonies).sort()) {
    const p=roomPolicy(name,memory,owners);
    if (!p) continue;
    result.investmentHeld+=p.reserves.held;result.investmentShortfall+=p.investment?.gap || 0;
    result.sustainableRecovery+=p.recovery?.sustainable || 0;
    result.rooms++;result.desiredIncome+=p.desiredIncome;result.committedExports+=p.committedExports;
    if (p.observedIncome!==null) {
      result.measuredRooms++;result.actualProduction+=p.observedIncome;
      result.incomeShortfall+=p.incomeShortfall ?? 0;result.availableIncome+=p.availableIncome ?? 0;
    }
    result.actions[p.recommendedAction]=(result.actions[p.recommendedAction] || 0)+1;
  }
  return result;
}
module.exports={roomPolicy,summary};
