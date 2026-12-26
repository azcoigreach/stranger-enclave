'use strict';
const config=require('core.config');
const funding=require('economy.funding');
const bodies=require('economy.remotecrew');
const ranking=require('operations.ranking');
const economics=require('economy.budget');

/** A temporary interruption can protect the productive crew for one lifetime.
 * A known disqualification removes its claim on replacement cash immediately.
 * @param {RemoteOperation} op @param {BotMemory} memory */
function eligibleRoute(op,memory){
  const info=memory.intel[op.room];
  return !op.retiring && op.routeValid!==false && !info?.owner && !Game.rooms[op.room]?.controller?.my &&
    memory.claimMission?.target!==op.room && (!info?.sources || info.sources.some(s=>s.id===op.sourceId && s.slots.length)) &&
    (op.reason==='ACTIVE' || (op.reason==='STALE_INTEL' || op.reason==='UNSAFE_REMOTE') && Game.time-op.checked<=CREEP_LIFE_TIME);
}
/** @param {ColonyRecord} rec @param {RemoteOperation} op @param {BotMemory} memory */
function replacementEligible(rec,op,memory){
  return op.delivered>0 && rec.investment?.sourceId!==op.sourceId && eligibleRoute(op,memory);
}
/** Reconstruct an unadmitted savings candidate from its recorded survey. Unknown
 * geometry cannot authorize spending the unpriced balance on a competing source.
 * @param {ColonyRecord} rec @param {BotMemory} memory @returns {RemoteOperation|undefined} */
function surveyedPledge(rec,memory){
  const f=rec.investment,survey=rec.expansion?.candidate;
  if(!f || !survey || survey.sourceId!==f.sourceId || survey.travel===null ||
      !memory.intel[f.room]?.sources?.some(s=>s.id===f.sourceId && s.slots.length))return;
  return {sourceId:f.sourceId,room:f.room,travel:survey.travel,carry:0,reason:'ACTIVE',
    delivered:0,spawnEnergy:0,checked:rec.expansion?.surveyedAt ?? f.checked};
}
/** One owner per room: explicitly pledged reservation, productive replacement,
 * pledged starter, then a stable admitted source. A new prospect comes last.
 * @param {ColonyRecord} rec @param {RemoteOperation} op @param {BotMemory} memory @param {RemoteOperation[]} [operations] */
function reservationOwner(rec,op,memory,operations=ranking.operations(rec)){
  const f=rec.investment;
  const peers=operations.filter(p=>p.room===op.room);
  if(f?.room===op.room && f.reservation>0 && !f.gap && !peers.some(p=>p.sourceId===f.sourceId)){
    const pending=surveyedPledge(rec,memory);
    if(pending)peers.push(pending);
  }
  const candidates=peers.map(p=>p.sourceId===op.sourceId ? op : p)
    .filter(p=>(p.reserve!==false || !p.delivered && op.reserve===true) && eligibleRoute(p,memory) && (p.reason==='ACTIVE' || replacementEligible(rec,p,memory)));
  /** @param {RemoteOperation} p */
  const priority=p=>p.sourceId===f?.sourceId && f.reservation>0 ? 0 : replacementEligible(rec,p,memory) ? 1 :
    p.sourceId===f?.sourceId ? 2 : 3;
  return candidates.sort((a,b)=>priority(a)-priority(b) || a.sourceId.localeCompare(b.sourceId))[0]?.sourceId ?? op.sourceId;
}
/** @param {Room} room @param {ColonyRecord} rec @param {BotMemory} memory @param {RemoteOperation} op @param {boolean} [shared] @param {ReturnType<typeof bodies.crew>} [plan] */
function quote(room,rec,memory,op,shared=reservationOwner(rec,op,memory)!==op.sourceId,plan=bodies.crew(room,op,memory.intel[op.room],rec)){
  const cost=plan.minerCost+plan.hauling+(shared ? 0 : plan.reserveCost);
  const peers=ranking.operations(rec).filter(p=>p.sourceId!==op.sourceId && p.reason==='ACTIVE' && !p.retiring &&
    p.reserve===op.reserve && Math.abs(p.travel-op.travel)<=25 && p.deliverySample?.from!==undefined && (p.deliverySample?.rate ?? 0)>0);
  const comparable=peers.length ? peers.reduce((n,p)=>n+(p.deliverySample?.rate || 0),0)/peers.length : Infinity;
  const gross=Math.min(op.grossIncome ?? 10,comparable);
  const net=gross-economics.remoteCosts({...op,reservationShare:shared ? 0 : 1});
  const parts=(plan.minerCost ? bodies.miner.length : 0)+2*plan.hauling/bodies.price([CARRY,MOVE])+
    (!shared && plan.reserveCost ? bodies.reserver.length : 0);
  const lead=2*op.travel+parts*CREEP_SPAWN_TIME;
  const payback=net>0 ? Math.ceil(lead+cost/net) : Infinity;
  const constraint=net<config.minimumRemoteNet ? 'UNPROFITABLE_REMOTE' :
    payback>config.minePaybackLifetimes*CREEP_LIFE_TIME ? 'PAYBACK_TOO_LONG' : null;
  return {cost,reservation:shared ? 0 : plan.reserveCost,net,payback,constraint};
}
/** Balance after senior obligations, including productive replacements. Keep any
 * deficit when evaluating a draw on a specific replacement provision.
 * @param {Room} room @param {ColonyRecord} rec @param {ReadonlyMap<string,number>} [reservations] */
function startupCash(room,rec,reservations){
  const bank=room.storage, pickup=reservations?.get('pickup:'+bank?.id) || 0;
  const assigned=reservations?.get('industry-pickup:'+bank?.id) || 0;
  return (bank?.store.energy || 0)-funding.protectedCash(rec,'startup',undefined,room)-pickup+
    (assigned ? Math.min(assigned,funding.queuedEnergy(rec,room)) : 0);
}
/** @param {ColonyRecord} rec @param {RemoteOperation} op @param {string} owner
 * @param {number} cost @param {number} available Balance after all senior obligations. */
function canFundReserver(rec,op,owner,cost,available){
  const pledge=rec.investment;
  // Without a competing startup, the established owner keeps its ordinary replacement priority.
  if(!pledge && op.delivered && op.sourceId===owner)return true;
  const provision=op.delivered ? Math.min(cost,rec.replacementReserve || 0,rec.replacementProvisions?.[op.sourceId]?.reserver || 0) : 0;
  let held=pledge && pledge.sourceId!==op.sourceId ? pledge.remaining : 0;
  // A fully provisioned replacement can draw its own cash while a junior startup
  // is still saving. Preserve every unit the startup has actually accumulated.
  if(pledge && provision===cost)held=Math.max(0,held-pledge.gap);
  return held+cost<=available+provision;
}
/** @param {Room} room @param {ColonyRecord} rec @param {number} required @param {ReadonlyMap<string,number>} [reservations] */
function progress(room,rec,required,reservations){
  const available=Math.max(0,startupCash(room,rec,reservations));
  const gap=Math.max(0,required-available);
  const surplus=rec.budget?.recovery?.surplus || 0;
  return {available,gap,eta:!gap ? 0 : surplus>0 ? Math.ceil(gap/surplus) : null};
}
/** Update current obligations without treating a price reduction as new savings.
 * Only reconciliation refreshes the checked date. Accepted bodies record progress separately.
 * @param {Room} room @param {ColonyRecord} rec @param {MineInvestment} f @param {ReturnType<typeof quote>} q
 * @param {ReadonlyMap<string,number>} [reservations] */
function revalue(room,rec,f,q,reservations){
  const p=progress(room,rec,q.cost,reservations);
  if(f.gap>0 && p.gap<f.gap && Math.min(q.cost,p.available)>Math.min(f.remaining,f.available))f.advanced=Game.time;
  Object.assign(f,p,{remaining:q.cost,reservation:q.reservation,net:q.net,payback:Number.isFinite(q.payback) ? q.payback : null});
  if(!q.constraint && f.decision!=='ROUTE_INTERRUPTED')f.decision=p.gap ? 'STARTUP_SHORTFALL' : 'FUNDED';
}
/** @param {Room} room @param {ColonyRecord} rec @param {BotMemory} memory @param {RemoteOperation} op @param {ReadonlyMap<string,number>} [reservations] */
function propose(room,rec,memory,op,reservations){
  const q=quote(room,rec,memory,op);
  if(q.constraint)return q.constraint;
  const f=rec.investment;
  if(f && f.sourceId===op.sourceId){
    revalue(room,rec,f,q,reservations);
    f.checked=Game.time;f.decision=f.gap ? 'STARTUP_SHORTFALL' : 'FUNDED';
    return f.decision;
  }
  const p=progress(room,rec,q.cost,reservations);
  rec.investment={room:op.room,sourceId:op.sourceId,cost:q.cost,reservation:q.reservation,remaining:q.cost,net:q.net,payback:q.payback,
    advanced:Game.time,checked:Game.time,decision:p.gap ? 'STARTUP_SHORTFALL' : 'FUNDED',...p};
  return rec.investment.decision;
}
// Carry only the unpaid cost. Other accepted spawns adjust the comparison pool
// without claiming a new remote provision. Any source can replenish the pool.
/** @param {ColonyRecord} rec @param {Room} room */
function reconcileRefill(rec,room){
  const hold=rec.spawnRefill;
  if(!hold)return;
  if(!room.storage?.my || room.storage.id!==hold.bank){delete rec.spawnRefill;return;}
  if(hold.tick===Game.time)return;
  hold.amount=Math.min(room.energyCapacityAvailable-room.energyAvailable,
    hold.amount-Math.max(0,room.energyAvailable-hold.pool));
  if(hold.amount<=0){delete rec.spawnRefill;return;}
  hold.pool=room.energyAvailable;hold.tick=Game.time;
}
/** @param {ColonyRecord} rec @param {Room} room @param {number} cost @param {boolean} funded */
function spendPool(rec,room,cost,funded){
  if(!room.storage?.my || !rec.budget || !funded && !rec.spawnRefill)return;
  const hold=rec.spawnRefill ||= {bank:room.storage.id,amount:0,pool:room.energyAvailable,tick:Game.time};
  hold.pool=Math.max(0,room.energyAvailable-cost);hold.tick=Game.time;
  if(funded)hold.amount+=cost;
}
/** Reconcile legacy operations, expiring crews, ownership and one optional startup.
 * @param {ColonySnapshot} colony @param {ColonyRecord} rec @param {BotMemory} memory */
function reconcile(colony,rec,memory){
  const room=colony.room,ops=ranking.operations(rec),f=rec.investment;
  if(rec.pendingRemote && (Game.creeps[rec.pendingRemote.name] || rec.pendingRemote.until<Game.time))delete rec.pendingRemote;
  if(!room.storage?.my || !rec.budget){delete rec.investment;delete rec.replacementReserve;delete rec.replacementProvisions;return;}
  if(f){
    const op=ops.find(o=>o.sourceId===f.sourceId),owner=ranking.sponsor(memory,f.room),info=memory.intel[f.room];
    const target=rec.budget.remoteTarget, claimed=Game.rooms[f.room]?.controller?.my || info?.owner || memory.claimMission?.target===f.room;
    const lostCapacity=!colony.spawns.length || colony.controller.level<3 || room.energyCapacityAvailable<750;
    if(claimed || lostCapacity || owner && owner!==room.name || op?.retiring || op?.routeValid===false ||
      op && ['SOURCE_UNAVAILABLE','INVALID_REMOTE_BOUNDARY'].includes(op.reason) ||
      !op && ops.filter(o=>!o.retiring).length>=target || Game.time-f.checked>CREEP_LIFE_TIME)delete rec.investment;
    else if(Game.time-f.advanced>CREEP_LIFE_TIME){
      if(rec.expansion)rec.expansion.investmentRetry={sourceId:f.sourceId,after:Game.time+500};
      delete rec.investment;
      if(op && !op.delivered)op.retiring=true;
    }else if(colony.hostiles.length || !info || Game.time-info.lastSeen>500 || !require('territory.intel').safe(info,room.controller?.owner?.username || '')){
      f.decision='ROUTE_INTERRUPTED';
    }else if(!op && f.decision==='ROUTE_INTERRUPTED'){f.decision='RECHECK_ROUTE';}
    else if(op && op.reason==='ACTIVE' && (require('core.cpu').slot('investment',room.name) || f.decision==='ROUTE_INTERRUPTED')){
      const q=quote(room,rec,memory,op);
      if(q.cost===0){op.startupPaid=true;delete rec.investment;}
      else if(q.constraint){
        if(!op.delivered)op.retiring=true;
        if(rec.expansion)rec.expansion.capacityReason=q.constraint;
        delete rec.investment;
      }
      else{
        revalue(room,rec,f,q);f.checked=Game.time;
        f.decision=f.gap ? 'STARTUP_SHORTFALL' : 'FUNDED';
      }
    }
  }
  if(!require('core.cpu').slot('investment',room.name) && rec.replacementReserve!==undefined)return;
  /** @type {NonNullable<ColonyRecord['replacementProvisions']>} */
  const provisions={};
  let total=0;
  const roster=require('colony.snapshot').assigned(room.name);
  for(const op of ops){
    if(!replacementEligible(rec,op,memory))continue;
    const plan=bodies.crew(room,op,memory.intel[op.room],rec,roster);
    const reserver=plan.reserveCost && reservationOwner(rec,op,memory)===op.sourceId ? plan.reserveCost : 0;
    const cost=plan.minerCost+plan.hauling+reserver;
    if(cost)provisions[op.sourceId]={remoteMiner:plan.minerCost,remoteHauler:plan.hauling,reserver};
    total+=cost;
  }
  rec.replacementReserve=total;
  if(total)rec.replacementProvisions=provisions;
  else delete rec.replacementProvisions;
  if(!f && !colony.hostiles.length){
    const legacy=ops.find(op=>!op.startupPaid && !op.retiring && !op.delivered && op.reason==='ACTIVE' &&
      op.routeValid!==false && op.room!==memory.claimMission?.target && ranking.sponsor(memory,op.room)===room.name);
    if(legacy && propose(room,rec,memory,legacy)==='FUNDED' && rec.investment?.remaining===0){
      legacy.startupPaid=true;delete rec.investment;
    }
  }
}
/** Release cash only on accepted bodies. Bridge the interval before Game.creeps exposes the new creep.
 * @param {ColonyRecord} rec @param {RemoteOperation} op @param {SpawnRequest} req @param {string} name @param {number} cost */
function spawned(rec,op,req,name,cost){
  rec.pendingRemote={name,role:req.role,room:op.room,sourceId:op.sourceId,carry:req.body.filter(p=>p===CARRY).length,
    until:Game.time+req.body.length*CREEP_SPAWN_TIME+1};
  const f=rec.investment;
  const mine=f && f.sourceId===op.sourceId && (req.role!=='reserver' || f.reservation>0);
  if(mine){
    if(req.role==='reserver')f.reservation=0;
    f.advanced=Game.time;
    f.remaining=Math.max(0,f.remaining-cost);
    if(!f.remaining){
      const funded=ranking.operations(rec).find(o=>o.sourceId===f.sourceId);
      if(funded)funded.startupPaid=true;
      delete rec.investment;
    }
  }else if(Memory.enclave && replacementEligible(rec,op,Memory.enclave)){
    const provision=rec.replacementProvisions?.[op.sourceId],role=req.role;
    if(!provision || role!=='remoteMiner' && role!=='remoteHauler' && role!=='reserver')return;
    const released=Math.min(cost,provision[role]);
    provision[role]-=released;
    rec.replacementReserve=Math.max(0,(rec.replacementReserve || 0)-released);
  }
}
module.exports={eligibleRoute,startupCash,canFundReserver,reconcileRefill,spendPool,progress,quote,surveyedPledge,reservationOwner,revalue,propose,reconcile,spawned};
