'use strict';

// Quotes cover one creep lifetime. A quote is neither a receipt nor permission
// to withdraw. The dispatchers recheck stores, routes and safety at execution.
const funding=require('economy.funding');

/** Cost of full terminal batches plus the last partial batch.
 * @param {number} amount @param {string} from @param {string} to */
function fee(amount,from,to){
  const batches=Math.floor(amount/1000), tail=amount%1000;
  return (batches ? batches*Game.market.calcTransactionCost(1000,from,to) : 0)+
    (tail ? Game.market.calcTransactionCost(tail,from,to) : 0);
}

/** @param {number} limit @param {number} cash @param {string} from @param {string} to */
function quote(limit,cash,from,to){
  const terminal=require('industry.terminal');
  const batchCost=1000+fee(1000,from,to);
  const batches=Math.min(Math.floor(limit/1000),Math.floor(cash/batchCost));
  const tail=terminal.affordableAmount(Math.min(1000,limit-batches*1000),true,cash-batches*batchCost,from,to);
  const amount=batches*1000+tail;
  return {amount,fee:fee(amount,from,to)};
}

/** Operating losses consume stock first. Never promise a forecast surplus
 * before it is liquid. Claims subsequently cover only the portion of the
 * commitment that measured recurring income cannot replace.
 * @param {ColonySnapshot} c @param {ColonyRecord} rec @param {ReadonlyMap<string,number>} reservations */
function balance(c,rec,reservations){
  const room=c.room, bank=room.storage, terminal=room.terminal;
  const stock=bank?.store.energy || 0;
  const liquid=terminal?.isActive() ? terminal.store.energy || 0 : 0;
  const shipment=rec.industry?.shipment, stage=rec.industry?.staging;
  // An older accepted send is already reflected in current physical stocks.
  const pending=shipment && shipment.tick===Game.time ?
    (shipment.resource===RESOURCE_ENERGY ? shipment.amount : 0)+
      (shipment.fee ?? Game.market.calcTransactionCost(shipment.amount,room.name,shipment.destination)) : 0;
  const staged=!shipment && stage ? Math.min(liquid,stage.energy) : 0;
  const pickups=reservations.get('pickup:'+bank?.id) || 0;
  const overlap=Math.min(reservations.get('industry-pickup:'+bank?.id)||0,funding.queuedEnergy(rec,room));
  const floor=require('economy.growth').importTarget(rec);
  const loss=rec.claimReserve ? 0 : Math.ceil(Math.max(0,-(rec.growth?.balance || 0))*CREEP_LIFE_TIME);
  const free=stock-floor-loss-Math.max(0,pickups-overlap);
  // During an active claim, stock is already collateral for that mission.
  const ceiling=rec.claimReserve ? Math.floor(Math.max(0,rec.growth?.balance || 0)*CREEP_LIFE_TIME) : Infinity;
  const cash=stock>=funding.floor(rec) ? Math.min(ceiling,Math.max(0,free+liquid-pending-staged)) : 0;
  return {c,cash,ground:Math.min(cash,Math.max(0,free)),spent:0};
}

/** @param {ColonySnapshot[]} colonies @param {BotMemory} memory
 * @param {ReadonlyMap<string,number>} reservations */
function allocate(colonies,memory,reservations){
  const growth=require('economy.growth'),terminal=require('industry.terminal');
  const records=memory.colonies;
  /** @type {Map<string,number>} */
  const pending=new Map();
  for(const {room} of colonies){
    const rec=records[room.name], shipment=rec.industry?.shipment,stage=rec.industry?.staging;
    rec.unfundedDemand=0;
    delete rec.supplyHome;
    delete rec.exportPlan;
    if(shipment?.resource===RESOURCE_ENERGY && Game.time-shipment.tick<=10){
      // Reconciliation runs later in the tick. Avoid counting a visible receipt again.
      const settled=Game.market.incomingTransactions?.some(t=>t.description===shipment.tag &&
        t.to===shipment.destination && t.amount===shipment.amount && t.resourceType===RESOURCE_ENERGY);
      if(!settled)pending.set(shipment.destination,(pending.get(shipment.destination)||0)+shipment.amount);
    }else if(!shipment && stage?.resource===RESOURCE_ENERGY && room.terminal?.isActive() &&
      terminal.connected(room.name,stage.destination)){
      pending.set(stage.destination,(pending.get(stage.destination)||0)+terminal.stagedPayload(room,stage));
    }
  }
  const donors=colonies.filter(c=>{
    const r=records[c.room.name];
    return !c.hostiles.length && c.room.storage?.my && c.room.storage.isActive() && c.spawns.length &&
      r.budget && r.growth && memory.defense?.rooms[c.room.name]?.mode!=='evacuate';
  }).map(c=>{
    const rec=records[c.room.name], account=balance(c,rec,reservations);
    const frontier=!!rec.growth?.frontier && c.room.energyCapacityAvailable>=750 &&
      growth.frontier(c.room,memory).some(n=>{
        const sponsor=require('operations.ranking').sponsor(memory,n);
        return (!sponsor || sponsor===c.room.name) &&
          require('territory.intel').scoutDestination(memory.intel[n],c.controller.owner?.username || '');
      });
    rec.exportPlan={tick:Game.time,available:account.cash,committed:0,outstanding:0,frontier};
    return {...account,frontier,exits:Object.values(Game.map.describeExits(c.room.name)||{})};
  });
  const requests=[];
  for(const dest of colonies){
    const room=dest.room, rec=records[room.name], prior=rec.supply;
    delete rec.supply;
    if(!room.storage?.my || !room.storage.isActive() || !rec.growth)continue;
    const liquid=room.storage.store.energy+(room.terminal?.isActive()?room.terminal.store.energy||0:0);
    const requested=Math.max(0,(dest.hostiles.length?funding.floor(rec):growth.supplyTarget(rec))-liquid);
    if(!requested)continue;
    const inbound=(pending.get(room.name)||0)+(terminal.incomingRelief(rec,room)?.energy||0)+
      (rec.industry?.transit?.energy||0)+(reservations.get(room.storage.id)||0);
    const need=Math.max(0,requested-inbound);
    const priority=dest.hostiles.length ? 0 : liquid<funding.floor(rec) ? 1 : (rec.forwardReserve || rec.forwardNeed) ? 2 : 3;
    // Partial service preserves the request age but restarts its wait for another turn.
    const open=prior && prior.unmet>0 ? prior : undefined;
    const since=open?.since ?? Game.time;
    const waitSince=open?.funded ? open.tick : open?.waitSince ?? since;
    rec.supply={tick:Game.time,since,waitSince,requested,inbound,funded:0,remaining:0,fee:0,unmet:need,reason:need?'NO_ROUTE':'IN_TRANSIT'};
    const minimum=dest.hostiles.length ? 1 : Math.min(1000,room.energyCapacityAvailable);
    if(need && need<minimum)rec.supply.reason='DELIVERY_THRESHOLD';
    else if(need)requests.push({dest,priority,previous:open?.funded || 0,plan:rec.supply});
  }
  requests.sort((a,b)=>a.priority-b.priority || a.plan.waitSince-b.plan.waitSince ||
    a.previous-b.previous || a.plan.since-b.plan.since || a.dest.room.name.localeCompare(b.dest.room.name));
  for(const {dest,plan} of requests){
    const room=dest.room, child=records[room.name], name=room.name;
    const carrier=child.relief && Game.creeps[child.relief.worker];
    const limit=Math.min(plan.unmet,10*CREEP_LIFE_TIME);
    const choices=[];
    const receiverSpace=room.terminal?.isActive() ?
      terminal.receivingSpace(room,child.industry,pending.get(name)||0) : 0;
    for(const account of donors){
      const home=account.c.room;
      if(home.name===name || (!account.frontier && account.cash<=account.spent))continue;
      const link=!!(home.terminal?.isActive() && room.terminal?.isActive());
      let cash=account.cash-account.spent, space=limit;
      if(link){
        if(!terminal.connected(home.name,name))continue;
        space=Math.min(limit,receiverSpace);
      }else{
        if(dest.hostiles.length || !account.exits.includes(name) || !home.storage || !room.storage ||
          !require('defense.movement').path(home.storage.pos,room.storage.pos,1,memory,account.c.controller.owner?.username||''))continue;
        cash=Math.min(cash,account.ground);
        space=Math.min(limit,room.storage.store.getFreeCapacity());
      }
      const offer=link && cash>0 && space>0 ? quote(space,cash,home.name,name) : {amount:Math.min(space,cash),fee:0};
      choices.push({account,home:home.name,link,offer,cash,active:!!carrier && carrier.memory.role==='reliefCarrier' &&
        !carrier.memory.reliefReturning && carrier.memory.targetRoom===name && carrier.memory.home===home.name});
    }
    choices.sort((a,b)=>Number(b.offer.amount>0)-Number(a.offer.amount>0) || Number(b.active)-Number(a.active) ||
      b.offer.amount-a.offer.amount || a.offer.fee-b.offer.fee || b.cash-a.cash || a.home.localeCompare(b.home));
    const best=choices[0];
    if(!best)continue;
    const {account,home,offer,link}=best;
    if(offer.amount>0){
      child.supplyHome=home;
      plan.funded=plan.remaining=offer.amount;plan.fee=offer.fee;plan.unmet-=offer.amount;
      plan.reason=plan.unmet?'PARTIAL':link?'TERMINAL':'GROUND';
      account.spent+=offer.amount+offer.fee;
      if(!link)account.ground-=offer.amount;
      const donor=records[home];
      donor.exportDemand=account.spent/CREEP_LIFE_TIME;
      if(donor.exportPlan)donor.exportPlan.outstanding=donor.exportPlan.committed=account.spent;
    }else plan.reason='NO_CAPACITY';
    const signal=choices.find(x=>x.account.frontier);
    if(signal && plan.unmet){
      const r=records[signal.home];
      r.unfundedDemand=(r.unfundedDemand||0)+Math.min(10,plan.unmet/CREEP_LIFE_TIME);
    }
  }
}
// Allow ordinary dispatch during warmup or a deferred planning interval.
/** @param {ColonyRecord} child @param {string} name */
function allowance(child,name){
  const plan=child.supply;
  if(!plan || Game.time-plan.tick>=require('core.config').intervals.regional)return Infinity;
  return child.supplyHome===name ? plan.remaining : 0;
}
/** Accepted cargo leaves available stock once. Only the receipt updates trade flows.
 * @param {BotMemory} memory @param {string} destination @param {string} name @param {number} amount */
function sent(memory,destination,name,amount){
  const child=memory.colonies[destination], donor=memory.colonies[name];
  const plan=child.supply, account=donor.exportPlan;
  if(!plan || !account || account.tick!==plan.tick || child.supplyHome!==name)return;
  const used=Math.min(plan.remaining,amount);
  const previousFee=plan.fee ? fee(plan.remaining,name,destination) : 0;
  plan.remaining-=used;
  const remainingFee=plan.fee ? fee(plan.remaining,name,destination) : 0;
  account.outstanding=Math.max(0,account.outstanding-used-previousFee+remainingFee);
  donor.exportDemand=account.outstanding/CREEP_LIFE_TIME;
}
module.exports={allocate,allowance,sent};
