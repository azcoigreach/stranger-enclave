'use strict';
const stock = require('industry.stock');
const growth=require('economy.growth');
const {job} = require('industry.reactions');

/** One accepted send or room-based deal per terminal and tick. Failed intents leave it available.
 * @type {Map<string,number>} */
const used = new Map();
/** @param {StructureTerminal} terminal @param {string} roomName */
function ready(terminal,roomName) { return !terminal.cooldown && used.get(roomName)!==Game.time; }
/** @param {StructureTerminal} terminal @param {()=>number} act */
function action(terminal, act) {
  if (!ready(terminal,terminal.room.name)) return ERR_BUSY;
  const result = act();
  if (result === OK) used.set(terminal.room.name,Game.time);
  return result;
}
/** @param {string} from @param {string} to */
function connected(from,to) { return Game.map.hasTerminalConnection?.(from,to) ?? true; }
/** @param {IndustryRoom} state @param {ColonyRecord} origin @param {BotMemory} memory */
function reconcile(state,origin,memory) {
  const pending = state.shipment;
  if (!pending) return;
  const tx = Game.market.incomingTransactions.find(t=>t.description === pending.tag && t.to === pending.destination &&
    t.resourceType === pending.resource && t.amount === pending.amount);
  if (tx) {
    stock.add(state.receipts ||= {},pending.resource,pending.amount);
    const dest=memory.colonies[pending.destination];
    growth.flows(origin).transferFees+=pending.fee ?? Game.market.calcTransactionCost(tx.amount,tx.from,tx.to);
    if(pending.resource===RESOURCE_ENERGY){
      growth.flows(origin).energyOut+=pending.amount;
      if(dest)growth.flows(dest).energyIn+=pending.amount;
    }
    state.terminal = 'RECEIPT_CONFIRMED';
    delete state.shipment;
  } else if (Game.time - pending.tick > 10) {
    state.terminal = 'RECEIPT_UNCONFIRMED';
    delete state.shipment;
  }
}
/** Clear a competing resource only when staging or receiving would otherwise stall.
 * @param {StructureTerminal} terminal @param {StructureStorage} bank @param {ResourceConstant} keep @param {number} amount */
function makeSpace(terminal,bank,keep,amount) {
  const resources = /** @type {ResourceConstant[]} */ (Object.keys(terminal.store));
  const resource = resources.find(r=>r!==keep && r!==RESOURCE_ENERGY && terminal.store[r]>0) ||
    (terminal.store.energy>1000 ? RESOURCE_ENERGY : undefined) ||
    (keep!==RESOURCE_ENERGY && terminal.store[keep]>0 ? keep : undefined);
  return resource ? job(terminal,bank,resource,Math.min(amount,resource===RESOURCE_ENERGY ? terminal.store.energy-1000 : terminal.store[resource])) : undefined;
}
/** Space left after accepted shipments and local terminal deliveries. A queued job
 * for the same source and resource includes amounts already on their way.
 * @param {Room} room @param {IndustryRoom | undefined} state @param {number} [inbound] */
function receivingSpace(room,state,inbound=0){
  const terminal=room.terminal;
  if(!terminal)return 0;
  const queued=state?.haul && state.haul.to===terminal.id ? state.haul : undefined;
  let carried=0, overlap=0;
  for(const creep of stock.crew(room)){
    const job=creep.memory.industryJob;
    if(creep.memory.role!=='industryHauler' || !stock.canHaul(creep) || !job || job.to!==terminal.id)continue;
    const amount=creep.store[job.resource] || 0;
    carried+=amount;
    if(queued && queued.from===job.from && queued.resource===job.resource)overlap+=amount;
  }
  return Math.max(0,terminal.store.getFreeCapacity()-inbound-carried-Math.max(0,(queued?.amount || 0)-overlap));
}
/** Both payload and fee must be fundable before requesting a pickup.
 * @param {number} limit @param {boolean} includePayload @param {number} budget @param {string} from @param {string} to */
function affordableAmount(limit,includePayload,budget,from,to) {
  const cost = (/** @type {number} */ n) => Game.market.calcTransactionCost(n,from,to) + (includePayload ? n : 0);
  let high = Math.floor(limit);
  if (high<=0) return 0;
  if (cost(high)<=budget) return high;
  let low = 0;
  while (low+1<high) {
    const mid = Math.floor((low+high)/2);
    if (cost(mid)<=budget) low=mid;
    else high=mid;
  }
  return low;
}
/** Payload the terminal could send using only the stock assigned to this stage.
 * @param {Room} room @param {NonNullable<IndustryRoom['staging']>} stage */
function stagedPayload(room,stage){
  const terminal=room.terminal;
  if(!terminal)return 0;
  return affordableAmount(Math.min(stage.amount,terminal.store[stage.resource] || 0),stage.resource===RESOURCE_ENERGY,
    Math.min(stage.energy,terminal.store.energy || 0),room.name,stage.destination);
}
/** @param {Room} room @param {IndustryRoom} state @param {ResourceConstant} resource
 * @param {number} spendable @param {ReadonlyMap<string,number>} [reservations] */
function surplus(room,state,resource,spendable,reservations) {
  const bank=room.storage, terminal=room.terminal;
  if (!bank || !terminal) return 0;
  const stored=resource===RESOURCE_ENERGY ? spendable : Math.max(0,(bank.store[resource] || 0)-
    (reservations?.get('pickup:'+bank.id+':'+resource) || 0));
  return Math.min(stored+(terminal.store[resource] || 0),(state.stock[resource] || 0)-(state.demand[resource] || 0));
}
/** The dispatcher's energy request includes stock and energy already on its way.
 * @param {Room} room @param {ColonyRecord} record @param {boolean} threatened @param {number} inboundEnergy */
function reliefRequest(room,record,threatened,inboundEnergy) {
  const floor=record.budget?.reserveFloor || 0;
  const liquid=(room.storage?.store.energy || 0)+(room.terminal?.store.energy || 0)+
    (record.industry?.transit?.energy || 0)+inboundEnergy;
  const shortfall=(threatened ? floor : growth.importTarget(record))-liquid;
  if (shortfall >= (threatened ? 1 : Math.max(1,Math.min(1000,room.energyCapacityAvailable))))
    return {room,resource:RESOURCE_ENERGY,missing:shortfall,priority:threatened ? -3 : liquid<floor ? -2 : -1};
}
/** @param {ColonyRecord} record @param {Room} room */
function incomingRelief(record,room) {
  const carrier=record.relief && Game.creeps[record.relief.worker];
  return carrier?.memory.role==='reliefCarrier' && carrier.memory.targetRoom===room.name &&
    !carrier.memory.reliefReturning ? carrier.store : undefined;
}

/** @param {ColonySnapshot[]} colonies @param {BotMemory} memory @param {Map<string,number>} [reservations] */
function run(colonies,memory,reservations) {
  const rooms = colonies.map(c=>c.room);
  const reserved = new Set();
  for (const room of rooms) {
    const state = memory.colonies[room.name]?.industry;
    if (state?.shipment) { reconcile(state,memory.colonies[room.name],memory); if (state.shipment) reserved.add(state.shipment.destination); }
  }
  if (!require('core.runtime').optionalWorkAllowed()) return;
  const receiving = colonies.filter(c=>c.controller.level >= 6 &&
    c.room.terminal?.isActive() && c.room.storage?.isActive() && memory.colonies[c.room.name]?.industry);
  const donors = receiving.filter(c=>!c.hostiles.length);
  const requests = receiving.flatMap(c=>{
    const state = /** @type {IndustryRoom} */ (memory.colonies[c.room.name].industry);
    const record = memory.colonies[c.room.name];
    const inbound=incomingRelief(record,c.room);
    const request=reliefRequest(c.room,record,c.hostiles.length>0,inbound?.energy || 0);
    const relief=request ? [request] : [];
    if (c.hostiles.length) return relief;
    return [...relief,...Object.entries(state.demand).map(([key,target])=>{
      const resource = /** @type {ResourceConstant} */ (key);
      const priority = Object.prototype.hasOwnProperty.call(state.targets || {OH:500},resource) ? 0 : state.batch?.reagents.some(r=>r===resource) ? 1 : 2;
      return {room:c.room,resource,missing:target-stock.total(state,resource)-(inbound?.[resource] || 0),priority};
    }).filter(r=>r.missing > 0)];
  }).sort((a,b)=>a.priority-b.priority || b.missing-a.missing || a.room.name.localeCompare(b.room.name) || a.resource.localeCompare(b.resource));
  // Release the outbound allocation when its original receiver or demand disappears.
  for(const {room} of colonies){
    const state=memory.colonies[room.name]?.industry,stage=state?.staging;
    if(!state || !stage)continue;
    if(!donors.some(c=>c.room===room) || (room.storage?.store.energy || 0)<require('economy.funding').floor(memory.colonies[room.name]) ||
        !connected(room.name,stage.destination) ||
        !requests.some(r=>r.room.name===stage.destination && r.resource===stage.resource)){
      delete state.staging;
      if(state.haul?.from===room.storage?.id && state.haul?.to===room.terminal?.id && !state.haul?.market)delete state.haul;
    }
  }
  for (const {room:dest,resource,missing,priority} of requests) {
    if (reserved.has(dest.name)) continue;
    const receiver = /** @type {StructureTerminal} */ (dest.terminal);
    for (const donor of donors) {
      const {room}=donor;
      if (room === dest || reserved.has(room.name)) continue;
      const record = memory.colonies[room.name], state = /** @type {IndustryRoom} */ (record.industry);
      const bank = /** @type {StructureStorage} */ (room.storage), terminal = /** @type {StructureTerminal} */ (room.terminal);
      if (state.shipment || terminal.cooldown || (!record.budget || bank.store.energy<require('economy.funding').floor(record))) continue;
      const stage=state.staging;
      if(stage && (stage.destination!==dest.name || stage.resource!==resource))continue;
      const spendable = Math.max(0,stock.spendable(record,room,reservations));
      const availableSurplus=surplus(room,state,resource,spendable,reservations);
      if (availableSurplus <= 0) continue;
      if (!connected(room.name,dest.name)) { state.terminal = 'DISCONNECTED_' + dest.name; continue; }
      // Local deliveries reserve first claim on their destination and source.
      const receiverState = /** @type {IndustryRoom} */ (memory.colonies[dest.name].industry);
      const free=receivingSpace(dest,receiverState); // Destinations with pending shipments were skipped above.
      // Existing staging and emergency tower supply retain priority over new quotes.
      const allowance=resource===RESOURCE_ENERGY && !stage && priority!==-3 ?
        require('economy.supply').allowance(memory.colonies[dest.name],room.name) : Infinity;
      // A full terminal still needs its local space-clearing job. The zero limit prevents a send.
      if(!allowance && free>0)continue;
      const limit = Math.min(stage?.amount ?? 1000,1000,missing,availableSurplus,free,allowance);
      const exportable=Math.max(0,Math.min(stage?.energy || 0,terminal.store.energy || 0),bank.store.energy+(terminal.store.energy || 0)-growth.importTarget(record)-
        (reservations?.get('pickup:'+bank.id) || 0));
      const energyBudget = resource===RESOURCE_ENERGY ? Math.min(availableSurplus,exportable) : Math.min(exportable,(terminal.store.energy || 0)+spendable,
        Math.max(0,(terminal.store.energy || 0)+bank.store.energy-(state.demand.energy || 0)));
      let amount = affordableAmount(limit,resource===RESOURCE_ENERGY,energyBudget,room.name,dest.name);
      if (amount <= 0) {
        state.terminal = free===0 ? 'DESTINATION_FULL' : 'WAIT_FEE_ENERGY';
        if (free===0) receiverState.haul ||= makeSpace(receiver,/** @type {StructureStorage} */ (dest.storage),resource,Math.min(missing,availableSurplus));
        continue;
      }
      const haul=state.haul;
      const terminalHaul=haul && (haul.from===terminal.id || haul.to===terminal.id);
      if(terminalHaul){
        if(!stage || haul.market || haul.from!==bank.id || haul.to!==terminal.id ||
          (haul.resource!==RESOURCE_ENERGY && haul.resource!==stage.resource))continue;
        // A lost courier and an unaffordable replacement must not hold an already
        // deliverable shipment. A live or funded courier still finishes its trip.
        if(stock.staffed(stock.crew(room),'industryHauler') ||
          require('industry.local').request(donor,record)?.role==='industryHauler')continue;
        amount=Math.min(amount,stagedPayload(room,stage));
        if(!amount)continue;
      }
      const fee = Game.market.calcTransactionCost(amount,room.name,dest.name);
      const available = terminal.store[resource] || 0;
      const energyNeeded = fee + (resource === RESOURCE_ENERGY ? amount : 0);
      if ((terminal.store.energy || 0) < energyNeeded || available < amount) {
        if (state.haul) continue;
        if ((terminal.store.energy || 0) < energyNeeded) {
          state.haul = job(bank,terminal,RESOURCE_ENERGY,Math.min(energyNeeded-(terminal.store.energy || 0),spendable));
          if(state.haul)state.staging={destination:dest.name,resource,amount,energy:Math.min(energyNeeded,(terminal.store.energy || 0)+state.haul.amount)};
          state.terminal = 'WAIT_FEE_ENERGY';
        } else {
          state.haul = job(bank,terminal,resource,amount-available);
          state.terminal = 'STAGE_' + resource;
        }
        if (!state.haul && terminal.store.getFreeCapacity()===0) {
          state.haul = makeSpace(terminal,bank,resource,amount + fee);
          state.terminal = 'SENDER_FULL';
        }
        // A different ready supplier can still satisfy the request.
        continue;
      }
      const tag = 'industry/' + room.name + '/' + Game.time;
      const result = action(terminal,()=>terminal.send(resource,amount,dest.name,tag));
      state.terminal = result === OK ? 'DISPATCHED' : 'SEND_FAILED_' + result;
      if (result !== OK) continue;
      if(resource===RESOURCE_ENERGY)require('economy.supply').sent(memory,dest.name,room.name,amount);
      if(terminalHaul)delete state.haul;
      delete state.staging;
      state.shipment = {tick:Game.time,destination:dest.name,resource,amount,tag,fee};
      reserved.add(dest.name);
      reserved.add(room.name);
      break;
    }
  }
}
module.exports = {run,connected,ready,action,affordableAmount,stagedPayload,receivingSpace,reliefRequest,incomingRelief,surplus};
