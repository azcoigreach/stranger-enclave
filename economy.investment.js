'use strict';
const config=require('core.config');
const funding=require('economy.funding');
const bodies=require('economy.remotecrew');
const ranking=require('operations.ranking');
const economics=require('economy.budget');

/** @param {Room} room @param {ColonyRecord} rec @param {BotMemory} memory @param {RemoteOperation} op @param {boolean} shared */
function quote(room,rec,memory,op,shared){
  const plan=bodies.crew(room,op,memory.intel[op.room],rec);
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
/** @param {Room} room @param {ColonyRecord} rec @param {number} required @param {ReadonlyMap<string,number>} [reservations] */
function progress(room,rec,required,reservations){
  const bank=room.storage,haul=rec.industry?.haul;
  const queued=bank && haul?.from===bank.id && haul.resource===RESOURCE_ENERGY ? haul.amount : 0;
  const pickup=reservations?.get('pickup:'+bank?.id) || 0;
  // Admission runs after local pickups and before industry haul intents. Only
  // the part of a queued job still in storage competes with those pickups.
  const inTransit=queued ? require('industry.stock').crew(room).reduce((sum,c)=>{
    const job=c.memory.industryJob;
    return sum+(job && job.from===bank?.id && job.to===haul?.to && job.resource===RESOURCE_ENERGY ? c.store.energy : 0);
  },0) : 0;
  const available=Math.max(0,(room.storage?.store.energy || 0)-funding.protectedCash(rec,'startup')-pickup-Math.max(0,queued-inTransit));
  const gap=Math.max(0,required-available);
  const surplus=rec.budget?.recovery?.surplus || 0;
  return {available,gap,eta:!gap ? 0 : surplus>0 ? Math.ceil(gap/surplus) : null};
}
/** @param {ColonyRecord} rec @param {RemoteOperation} op */
function shared(rec,op){return ranking.operations(rec).some(p=>p.sourceId!==op.sourceId && p.room===op.room &&
  !p.retiring && p.reason==='ACTIVE' && p.reserve!==false);}
/** @param {Room} room @param {ColonyRecord} rec @param {BotMemory} memory @param {RemoteOperation} op @param {ReadonlyMap<string,number>} [reservations] */
function propose(room,rec,memory,op,reservations){
  const q=quote(room,rec,memory,op,shared(rec,op));
  if(q.constraint)return q.constraint;
  const p=progress(room,rec,q.cost,reservations);
  const old=rec.investment, same=old?.sourceId===op.sourceId;
  const advanced=!same || p.gap<old.gap;
  rec.investment={room:op.room,sourceId:op.sourceId,cost:q.cost,reservation:q.reservation,remaining:q.cost,net:q.net,payback:q.payback,
    advanced:advanced ? Game.time : old.advanced,checked:Game.time,decision:p.gap ? 'STARTUP_SHORTFALL' : 'FUNDED',...p};
  return rec.investment.decision;
}
/** Reconcile legacy operations, expiring crews, ownership and one optional startup.
 * @param {ColonySnapshot} colony @param {ColonyRecord} rec @param {BotMemory} memory */
function reconcile(colony,rec,memory){
  const room=colony.room,ops=ranking.operations(rec),f=rec.investment;
  if(rec.pendingRemote && (Game.creeps[rec.pendingRemote.name] || rec.pendingRemote.until<Game.time))delete rec.pendingRemote;
  if(!room.storage?.my || !rec.budget){delete rec.investment;delete rec.replacementReserve;return;}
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
    else if(op && op.reason==='ACTIVE' && (Game.time%25===0 || f.decision==='ROUTE_INTERRUPTED')){
      const q=quote(room,rec,memory,op,shared(rec,op));
      if(q.cost===0){op.startupPaid=true;delete rec.investment;}
      else if(q.constraint){
        if(!op.delivered)op.retiring=true;
        if(rec.expansion)rec.expansion.capacityReason=q.constraint;
        delete rec.investment;
      }
      else{
        const p=progress(room,rec,q.cost);
        if(q.cost<f.remaining || p.gap<f.gap)f.advanced=Game.time;
        f.remaining=q.cost;f.reservation=q.reservation;Object.assign(f,p);f.checked=Game.time;
        f.decision=f.gap ? 'STARTUP_SHORTFALL' : 'FUNDED';
      }
    }
  }
  if(Game.time%25!==0 && rec.replacementReserve!==undefined)return;
  const reserved=new Set();
  let total=0;
  for(const op of ops){
    const interrupted=['STALE_INTEL','UNSAFE_REMOTE'].includes(op.reason) && Game.time-op.checked<=CREEP_LIFE_TIME;
    if(op.retiring || op.delivered<=0 || op.routeValid===false || op.reason!=='ACTIVE' && !interrupted ||
      rec.investment?.sourceId===op.sourceId || memory.claimMission?.target===op.room)continue;
    const plan=bodies.crew(room,op,memory.intel[op.room],rec);
    total+=plan.minerCost+plan.hauling+(reserved.has(op.room) ? 0 : plan.reserveCost);
    if(plan.reserveCost)reserved.add(op.room);
  }
  rec.replacementReserve=total;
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
  const mine=f && (req.role==='reserver' ? f.room===op.room && f.reservation>0 : f.sourceId===op.sourceId);
  if(mine){
    if(req.role==='reserver')f.reservation=0;
    f.advanced=Game.time;
    f.remaining=Math.max(0,f.remaining-cost);
    if(!f.remaining){
      const funded=ranking.operations(rec).find(o=>o.sourceId===f.sourceId);
      if(funded)funded.startupPaid=true;
      delete rec.investment;
    }
  }else if(op.delivered>0 || req.role==='reserver' && ranking.operations(rec).some(peer=>
    peer.room===op.room && peer.delivered>0 && !peer.retiring && peer.reserve!==false)){
    rec.replacementReserve=Math.max(0,(rec.replacementReserve || 0)-cost);
  }
}
module.exports={progress,quote,shared,propose,reconcile,spawned};
