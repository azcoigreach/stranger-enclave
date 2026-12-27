'use strict';

const growth=require('economy.growth');
const terminalOps=require('industry.terminal');
const stock=require('industry.stock');
const config=require('core.config');

/** Use seven completed market history rows. Require liquidity and keep the configured absolute ceiling.
 * @param {ResourceConstant} resource */
function average(resource){
  const history=Game.market.getHistory(resource);
  if(!Array.isArray(history))return 0;
  const days=history.filter(d=>d.volume>0 && d.avgPrice>0)
    .sort((a,b)=>b.date.localeCompare(a.date)).slice(1,8);
  const volume=days.reduce((sum,d)=>sum+d.volume,0);
  return volume ? days.reduce((sum,d)=>sum+d.volume*d.avgPrice,0)/volume : 0;
}

/** Reserve cargo space at the receiving terminal and energy at the sending room before
 * allocating the remaining internal supply. Amounts stay tick-local until a receipt settles.
 * @param {ColonySnapshot[]} hubs @param {ColonySnapshot[]} colonies @param {BotMemory} memory @param {Map<string,number>} reservations */
function residualNeeds(hubs,colonies,memory,reservations){
  /** @type {Map<string,{cargo:number,energy:number}>} */
  const inbound=new Map();
  /** @type {Map<string,number>} */ const stagedEnergy=new Map();
  const rooms=colonies.map(colony=>{
    const room=colony.room, record=memory.colonies[room.name], shipment=record.industry?.shipment;
    let liquid=(room.storage?.store.energy || 0)+(room.terminal?.isActive() ? room.terminal.store.energy || 0 : 0);
    if(shipment){
      const incoming=inbound.get(shipment.destination) || {cargo:0,energy:0};
      const energy=shipment.resource===RESOURCE_ENERGY ? shipment.amount : 0;
      incoming.cargo+=shipment.amount;
      incoming.energy+=energy;
      inbound.set(shipment.destination,incoming);
      liquid-=energy+(shipment.fee ?? Game.market.calcTransactionCost(shipment.amount,room.name,shipment.destination));
    }
    const stage=record.industry?.staging;
    if(!shipment && stage && room.terminal?.isActive()){
      // The unpaid storage leg is already in importTarget. The terminal stock
      // belongs to this receiver until dispatch or cancellation.
      liquid-=Math.min(stage.energy,room.terminal.store.energy || 0);
      if(stage.resource===RESOURCE_ENERGY && terminalOps.connected(room.name,stage.destination)){
        const payload=terminalOps.stagedPayload(room,stage);
        stagedEnergy.set(stage.destination,(stagedEnergy.get(stage.destination)||0)+payload);
      }
    }
    const headroom=liquid-growth.importTarget(record);
    const spare=record.budget && !colony.hostiles.length && room.storage?.isActive()
      ? Math.max(0,headroom-(reservations.get('pickup:'+room.storage.id)||0)) : 0;
    return {colony,room,record,headroom,spare};
  }).sort((a,b)=>a.room.name.localeCompare(b.room.name));
  const hubsByName=new Set(hubs.map(c=>c.room.name));
  const bidRoom=memory.market?.bid?.room;
  // Cover other buyers first so flexible internal supply can coexist with a funded bid.
  const destinations=rooms.filter(c=>hubsByName.has(c.room.name)).sort((a,b)=>
    Number(a.room.name===bidRoom)-Number(b.room.name===bidRoom));
  /** @type {Map<string,number>} */ const needs=new Map();
  /** @type {Map<string,number>} */ const space=new Map();
  for(const dest of destinations){
    const {room,record}=dest;
    if(!room.terminal || !record.growth)continue;
    const incoming=inbound.get(room.name);
    const free=terminalOps.receivingSpace(room,record.industry,incoming?.cargo);
    space.set(room.name,free);
    const carrier=record.relief && Game.creeps[record.relief.worker];
    const carried=carrier?.memory.role==='reliefCarrier' && !carrier.memory.reliefReturning ? carrier.store.energy : 0;
    const shortage=-dest.headroom-(incoming?.energy || 0)-(record.industry?.transit.energy || 0)-
      carried-Math.max(0,record.growth.balance)*ENERGY_REGEN_TIME;
    let need=Math.max(0,Math.min(Math.floor(shortage),free)-(stagedEnergy.get(room.name) || 0));
    for(const donor of rooms){
      if(!need)break;
      if(donor===dest || !donor.spare)continue;
      const origin=donor.room;
      if(origin.terminal?.isActive()){
        if(!terminalOps.connected(origin.name,room.name))continue;
        const payload=terminalOps.affordableAmount(need,true,donor.spare,origin.name,room.name);
        if(!payload)continue;
        donor.spare-=payload+Game.market.calcTransactionCost(payload,origin.name,room.name);
        need-=payload;
      }else if(!carried && record.relief?.sponsor===origin.name && donor.record.growth &&
          Object.values(Game.map.describeExits(origin.name)||{}).includes(room.name) &&
          require('defense.movement').safe(origin.name,memory,donor.colony.controller.owner?.username || '')){
        const load=Math.min(need,300,donor.spare);
        donor.spare-=load;
        need-=load;
      }
    }
    needs.set(room.name,need);
  }
  return {needs,space};
}

/** @param {Room} room @param {ResourceConstant} resource @param {ORDER_BUY|ORDER_SELL} type */
function orders(room,resource,type){
  return Game.market.getAllOrders({resourceType:resource,type}).filter(o=>o.amount>0 && o.roomName &&
    o.roomName!==room.name && !Game.market.orders[o.id] && terminalOps.connected(room.name,o.roomName));
}

/** Track only the finite order created by this bot. Leave orders with ambiguous ownership untouched.
 * @param {NonNullable<BotMemory['market']>} state @param {BotMemory} memory @param {ColonySnapshot[]} colonies
 * @param {ReturnType<typeof residualNeeds>} [allocation] */
function reconcileBid(state,memory,colonies,allocation){
  const bid=state.bid;
  if(!bid)return;
  let order=bid.id ? Game.market.orders[bid.id] : undefined;
  if(!bid.id){
    const matches=Object.values(Game.market.orders).filter(o=>o.roomName===bid.room && o.type===ORDER_BUY &&
      o.resourceType===RESOURCE_ENERGY && o.price===bid.price && o.totalAmount===bid.amount && o.created>=bid.tick && o.created<=bid.tick+1);
    if(matches.length===1)order=matches[0];
  }
  if(!order){
    if(Game.time>bid.tick+10)delete state.bid;
    return;
  }
  if(!bid.id && memory.colonies[bid.room]){
    const ledger=growth.flows(memory.colonies[bid.room]);
    ledger.listingFees=(ledger.listingFees || 0)+bid.price*bid.amount*0.05;
  }
  bid.id=order.id;
  if(!order.remainingAmount){delete state.bid;state.reason='BID_FILLED';return;}
  const need=allocation?.needs.get(bid.room) || 0;
  const withdraw=allocation && (!need || need+config.marketMinimumBatch<order.remainingAmount || Game.time-bid.tick>=CREEP_LIFE_TIME);
  let free=allocation?.space.get(bid.room) || 0;
  const room=Game.rooms[bid.room];
  if(!allocation && room){
    let inbound=0;
    for(const c of colonies){
      const shipment=memory.colonies[c.room.name].industry?.shipment;
      if(shipment?.destination===bid.room)inbound+=shipment.amount;
    }
    free=terminalOps.receivingSpace(room,memory.colonies[bid.room]?.industry,inbound);
  }
  if(withdraw || free<order.remainingAmount){
    if(Game.market.cancelOrder(order.id)===OK){delete state.bid;state.reason='BID_WITHDRAWN';}
  }
}

/** @param {Room} room @param {number} need @param {number} ceiling @param {number} credits @param {NonNullable<BotMemory['market']>} state @param {ColonyRecord} record @param {Map<string,number>} reservations */
function buy(room,need,ceiling,credits,state,record,reservations){
  const terminal=room.terminal;
  if(!terminal || credits<=0)return;
  const availableFee=Math.max(0,terminal.store.energy-(record.industry?.staging?.energy || 0));
  if(terminal.cooldown){state.reason='TERMINAL_COOLDOWN';return;}
  const offers=orders(room,RESOURCE_ENERGY,ORDER_SELL).filter(o=>o.price<=ceiling).map(o=>{
    const from=/** @type {string} */(o.roomName);
    const limit=Math.min(o.amount,need,config.marketBatch,Math.floor(credits/o.price));
    const fee=Game.market.calcTransactionCost(limit,room.name,from);
    const amount=terminalOps.affordableAmount(limit,false,availableFee,room.name,from);
    const net=amount-Game.market.calcTransactionCost(amount,room.name,from);
    return {o,amount,fee,limit,price:net>0 ? o.price*amount/net : Infinity,
      stagedPrice:limit>fee ? o.price*limit/(limit-fee) : Infinity};
  });
  const quotes=offers.filter(q=>q.amount>=config.marketMinimumBatch && q.price<=ceiling)
    .sort((a,b)=>a.price-b.price||a.o.id.localeCompare(b.o.id));
  const best=quotes[0];
  if(best && terminalOps.connected(room.name,/** @type {string} */(best.o.roomName)) &&
    terminalOps.action(terminal,()=>Game.market.deal(best.o.id,best.amount,room.name))===OK){
    delete state.feeWait;
    if(record.industry)record.industry.marketAction=Game.time;
    state.pending={id:best.o.id,room:room.name,tick:Game.time,buy:true};
    state.reason='PURCHASE_SUBMITTED';return;
  }
  // Stage a fee from spendable storage when doing so unlocks a favorable ask.
  const spendable=stock.spendable(record,room,reservations);
  const stage=offers.filter(q=>q.limit>=config.marketMinimumBatch && q.stagedPrice<=ceiling &&
    q.fee>terminal.store.energy && q.fee-terminal.store.energy<=spendable)
    .sort((a,b)=>a.stagedPrice-b.stagedPrice || a.o.id.localeCompare(b.o.id))[0];
  if(stage && record.industry && !record.industry.staging && (!state.feeWait || state.feeWait.room!==room.name || Game.time-state.feeWait.tick<=200)){
    if(state.feeWait?.room!==room.name)state.feeWait={room:room.name,tick:Game.time};
    record.industry.marketStage={resource:RESOURCE_ENERGY,amount:stage.fee,until:Game.time+100};
    state.reason='STAGE_DEAL_FEE';return;
  }
  delete state.feeWait;
  const price=Math.floor(ceiling/1.05*1000)/1000;
  const amount=Math.min(config.marketBatch,need,Math.floor(credits/(price*1.05)));
  if(price<=0 || amount<config.marketMinimumBatch)return;
  if(Game.market.createOrder({type:ORDER_BUY,resourceType:RESOURCE_ENERGY,roomName:room.name,price,totalAmount:amount})===OK){
    state.bid={room:room.name,price,amount,tick:Game.time};state.lastBuy=Game.time;state.reason='BID_PLACED';
  }
}

/** Sell a native mineral only above both local stock commitments and all outstanding owned-room demand.
 * @param {ColonySnapshot} colony @param {ColonySnapshot[]} colonies @param {BotMemory} memory @param {number} energyValue @param {Map<string,number>} reservations */
function sell(colony,colonies,memory,energyValue,reservations){
  const room=colony.room,record=memory.colonies[room.name],industry=record.industry,terminal=room.terminal,bank=room.storage;
  if(!industry || !terminal || !bank || terminal.cooldown || industry.haul || industry.staging || industry.shipment)return false;
  const mineral=room.find(FIND_MINERALS)[0]?.mineralType;
  if(!mineral)return false;
  const keep=Math.max(industry.targets?.[mineral] ?? 3000,industry.demand[mineral] || 0);
  const others=colonies.reduce((sum,c)=>{
    const s=memory.colonies[c.room.name].industry;
    return !s || c===colony ? sum : sum+Math.max(0,(s.demand[mineral]||0)-stock.total(s,mineral));
  },0);
  const listed=Object.values(Game.market.orders).filter(o=>o.roomName===room.name && o.type===ORDER_SELL && o.resourceType===mineral)
    .reduce((sum,o)=>sum+o.remainingAmount,0);
  const surplus=Math.min((industry.stock[mineral]||0)-keep-others-listed,(bank.store[mineral]||0)+(terminal.store[mineral]||0)-
    (reservations.get('pickup:'+bank.id+':'+mineral)||0));
  const freeEnergy=bank.store.energy+terminal.store.energy-growth.importTarget(record)-(reservations.get('pickup:'+bank.id)||0);
  if(surplus<config.marketMinimumBatch || freeEnergy<=0)return false;
  const floor=average(mineral);
  if(!floor)return false;
  const quotes=orders(room,mineral,ORDER_BUY).map(o=>{
    const amount=Math.min(1000,surplus,o.amount);
    const fee=Game.market.calcTransactionCost(amount,room.name,/** @type {string} */(o.roomName));
    return {o,amount,fee,price:o.price-energyValue*fee/amount};
  }).filter(q=>q.amount>=config.marketMinimumBatch && q.fee<=freeEnergy && q.price>=floor*0.8)
    .sort((a,b)=>b.price-a.price||a.o.id.localeCompare(b.o.id));
  const best=quotes[0];
  if(!best)return false;
  if(terminal.store.energy<best.fee)industry.marketStage={resource:RESOURCE_ENERGY,amount:best.fee,until:Game.time+99};
  else if((terminal.store[mineral] || 0)<best.amount)industry.marketStage={resource:mineral,amount:best.amount,until:Game.time+99};
  else if(terminalOps.connected(room.name,/** @type {string} */(best.o.roomName)) &&
    terminalOps.action(terminal,()=>Game.market.deal(best.o.id,best.amount,room.name))===OK){
    industry.marketAction=Game.time;
    const state=memory.market;
    if(state)state.pending={id:best.o.id,room:room.name,tick:Game.time,buy:false};
    return true;
  }
  return false;
}

/** Account for resolved trades in currently owned rooms. The dealer pays the energy fee.
 * @param {BotMemory} memory @param {NonNullable<BotMemory['market']>} state */
function receipts(memory,state){
  const since=state.lastReceiptTick ?? Game.time-2;
  for(const incoming of [true,false]){
    const transactions=incoming ? Game.market.incomingTransactions : Game.market.outgoingTransactions;
    for(const tx of transactions || []){
      if(tx.time<=since)break; // The engine returns newest transactions first.
      if(!tx.order || tx.time>=Game.time)continue;
      const name=incoming ? tx.to : tx.from;
      if(!Game.rooms[name]?.controller?.my || !memory.colonies[name])continue;
      const pending=state.pending;
      if(pending && pending.id===tx.order.id && pending.room===name && pending.buy===incoming && tx.time>=pending.tick){
        state.reason=incoming ? 'BOUGHT_ENERGY' : 'SOLD_OVERFLOW';
        if(incoming)state.lastBuy=tx.time;
        delete state.pending;
      }
      const totals=growth.flows(memory.colonies[name]);
      if(incoming)totals.creditsSpent+=tx.order.price*tx.amount;
      else totals.creditsEarned+=tx.order.price*tx.amount;
      if(tx.resourceType===RESOURCE_ENERGY){
        if(incoming)totals.energyIn+=tx.amount;
        else totals.energyOut+=tx.amount;
      }
      if(tx.order.type===(incoming ? ORDER_SELL : ORDER_BUY))totals.marketFees+=Game.market.calcTransactionCost(tx.amount,tx.from,tx.to);
    }
  }
  if(state.pending && Game.time-state.pending.tick>10){state.reason='DEAL_UNCONFIRMED';delete state.pending;}
  state.lastReceiptTick=Game.time-1;
}

/** @param {ColonySnapshot[]} colonies @param {BotMemory} memory @param {Map<string,number>} reservations
 * @param {ReturnType<typeof import('core.cpu').scheduler>} [schedule] */
function run(colonies,memory,reservations,schedule){
  if(!Game.market?.getHistory)return;
  const state=memory.market ||= {reason:'OBSERVING'};
  receipts(memory,state);
  const evaluate=()=>evaluateMarket(colonies,memory,reservations,state);
  if(schedule){
    if(schedule.periodic('market',undefined,evaluate))return;
  }else if(require('core.cpu').slot('market') && require('core.runtime').optionalWorkAllowed()){
    evaluate();return;
  }
  if(state.bid)reconcileBid(state,memory,colonies);
}

/** @param {ColonySnapshot[]} colonies @param {BotMemory} memory @param {Map<string,number>} reservations
 * @param {NonNullable<BotMemory['market']>} state */
function evaluateMarket(colonies,memory,reservations,state){
  const hubs=colonies.filter(c=>c.room.terminal?.isActive() && c.room.storage?.isActive() && !c.hostiles.length &&
    memory.colonies[c.room.name].growth);
  if(!hubs.length && !state.bid)return;
  const allocation=residualNeeds(hubs,colonies,memory,reservations);
  const {needs}=allocation;
  const ceiling=Math.min(config.marketDeliveredCeiling,average(RESOURCE_ENERGY));
  const open=Object.values(Game.market.orders);
  const committed=open.filter(o=>o.type===ORDER_BUY).reduce((sum,o)=>sum+o.remainingAmount*o.price,0);
  if(state.bid && (state.bid.price*1.05>ceiling+0.000001 || Game.market.credits-committed<config.marketCreditFloor))
    needs.set(state.bid.room,0);
  reconcileBid(state,memory,colonies,allocation);
  if(!ceiling){state.reason='WAIT_MARKET_HISTORY';return;}
  const buyer=hubs.slice().sort((a,b)=>(needs.get(b.room.name)||0)-(needs.get(a.room.name)||0) || a.room.name.localeCompare(b.room.name))[0];
  const need=buyer && needs.get(buyer.room.name) || 0;
  if(buyer && need>=config.marketMinimumBatch){
    const covered=state.bid || open.some(o=>o.roomName===buyer.room.name && o.type===ORDER_BUY && o.resourceType===RESOURCE_ENERGY && o.remainingAmount>0);
    if(!covered && (state.lastBuy===undefined || Game.time-state.lastBuy>=CREEP_LIFE_TIME)){
      buy(buyer.room,need,ceiling,Game.market.credits-config.marketCreditFloor-committed,state,memory.colonies[buyer.room.name],reservations);
      if(state.pending || state.feeWait)return;
    }
  }
  for(const c of hubs){
    if(!require('core.runtime').optionalWorkAllowed())return;
    if(!needs.get(c.room.name) && sell(c,colonies,memory,ceiling,reservations)){state.reason='SALE_SUBMITTED';return;}
  }
}
module.exports={run};
