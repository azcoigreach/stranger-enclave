'use strict';
const intel = require('territory.intel');
const movement = require('movement.remote');
const territory = require('territory.policy');
const runtime = require('core.runtime');
const config = require('core.config');
const economics = require('economy.budget');
const ranking = require('operations.ranking');
const bodies=require('economy.remotecrew');
const investment=require('economy.investment');
const threat = require('defense.threat');

/** @param {string} home @param {string} role @param {string} [target] @param {string} [sourceId] */
function population(home,role,target,sourceId) {
  return require('colony.snapshot').assigned(home).filter(c => c.memory.role === role &&
    (!target || c.memory.targetRoom === target) && (!sourceId || c.memory.sourceId === sourceId));
}
/** @param {Creep} creep @param {number} travel */
function viable(creep,travel) {
  return creep.spawning || (creep.ticksToLive || 0) > creep.body.length * CREEP_SPAWN_TIME + travel + 20;
}
// A due path check may serve both arbitration and the later state update in this tick.
/** @type {WeakMap<RemoteOperation,{tick:number,distance:number|null,deferred:boolean}>} */
const checkedPaths=new WeakMap();
// Only unfinished detours cross ticks. Key them by game identity; Memory objects
// can be recreated on every tick. Prune abandoned work at the route-check horizon.
/** @type {Map<string,{since:number,geometry:string}>} */
const deferredDetours=new Map();
let prunedAt=-1;
/** Reuse a completed search even if it consumed the remaining optional CPU.
 * Undefined defers work. Null is a completed, inaccessible route.
 * @param {StructureStorage|StructureSpawn} anchor @param {RemoteOperation} op @param {IntelSource} source */
function routeDistance(anchor,op,source){
  const path=checkedPaths.get(op);
  if(path?.tick===Game.time && !path.deferred)return path.distance;
  if(!runtime.optionalWorkAllowed())return undefined;
  const target=new RoomPosition(source.x,source.y,op.room);
  if(prunedAt!==Game.time){
    for(const [key,job] of deferredDetours)if(Game.time-job.since>=config.intervals.remoteRoute)deferredDetours.delete(key);
    prunedAt=Game.time;
  }
  const key=anchor.pos.roomName+'/'+op.room+'/'+source.id;
  const pending=deferredDetours.get(key);
  const passage=Memory.enclave?.lastPassage;
  const geometry=()=>JSON.stringify([anchor.id,anchor.pos.x,anchor.pos.y,source.x,source.y,source.slots,
    op.checked,passage?.goal,passage?.finished]);
  const resume=pending && pending.geometry===geometry();
  let deferred=false;
  const onDeferred=()=>{deferred=true;};
  const distance=resume ?
    require('operations.passage').detourDistance(anchor.pos,target,onDeferred) : movement.distance(anchor.pos,target,source.slots,onDeferred);
  if(deferred && !resume)deferredDetours.set(key,{since:Game.time,geometry:geometry()});
  if(!deferred)deferredDetours.delete(key);
  checkedPaths.set(op,{tick:Game.time,distance,deferred});
  return deferred ? undefined : distance;
}
/** Refresh economics from the known distance between path checks. Below reserver
 * capacity, count a banked reservation only if it covers spawning, travel and a full working life.
 * @param {ColonySnapshot} colony @param {StructureStorage|StructureSpawn} anchor @param {RemoteOperation} op
 * @param {IntelRecord} info @param {IntelSource} source @param {ColonyRecord} rec @param {BotMemory} memory */
function currentRoute(colony,anchor,op,info,source,rec,memory,refresh=true){
  const due=refresh && Game.time-op.checked>=config.intervals.remoteRoute;
  const distance=due ? routeDistance(anchor,op,source) : op.travel;
  if(distance===undefined)return;
  const checked=due ? Game.time : op.checked;
  if(distance===null || distance>config.maxRemoteTravel)return {...op,checked,routeValid:false,incomeBlocked:undefined};
  if(!due && op.routeValid===false && !op.incomeBlocked)return op;
  const reserve=colony.room.energyCapacityAvailable>=bodies.price(bodies.reserver);
  const banked=bodies.reservationTicks(colony.room,info)>=CREEP_LIFE_TIME+2*distance+MAX_CREEP_SIZE*CREEP_SPAWN_TIME;
  const grossIncome=ranking.income(source,reserve || banked);
  const neutral=ranking.income(source,false);
  const bankChanged=!reserve && (banked ? op.grossIncome===neutral && grossIncome>neutral : (op.grossIncome ?? 0)>neutral);
  if(!due && op.reserve===reserve && !bankChanged)return op;
  const carry=Math.ceil((distance*2+10)*grossIncome/CARRY_CAPACITY)+(op.extraCarry || 0);
  const revised={...op,checked,travel:distance,carry,reserve,grossIncome};
  const shared=investment.reservationOwner(rec,revised,memory)!==op.sourceId;
  revised.routeValid=economics.remoteNet({...revised,reservationShare:shared ? 0 : 1,deliverySample:undefined})>=config.minimumRemoteNet;
  revised.incomeBlocked=revised.routeValid ? undefined : true;
  if(revised.routeValid && op.reason==='NO_ECONOMIC_ROUTE')revised.reason='ACTIVE';
  return revised;
}
/** Update state independently of spawn arbitration. One operation per source, bounded by the colony budget.
 * Metrics count resolved transfer events, never accepted intents as deliveries.
 * @param {ColonySnapshot} colony @param {BotMemory} memory @param {ColonyRecord} record @param {ReadonlyMap<string,number>} [reservations]
 */
function update(colony,memory,record,reservations) {
  const state = record.expansion || (record.expansion = {reason:'WAIT_STORAGE'});
  const home = colony.room.name, storage = colony.room.storage?.my ? colony.room.storage : undefined;
  const anchor = storage || colony.spawns[0];
  const canMine = anchor && colony.controller.level >= 3 && colony.room.energyCapacityAvailable >= 750;
  const ops=state.remotes || (state.remotes=state.remote ? [state.remote] : []);
  // Restore the compatibility alias after JSON serialization; never duplicate operation state.
  state.remote=ops[0];
  for (const op of ops) {
    if (op.measuredTick !== Game.time) {
      const actors = new Set(op.actors || []);
      for (const event of colony.room.getEventLog()) {
        if (event.event === EVENT_TRANSFER && actors.has(event.objectId) &&
          event.data.resourceType === RESOURCE_ENERGY) op.delivered += event.data.amount;
      }
      op.measuredTick = Game.time;
      const carriers=population(home,'remoteHauler',op.room,op.sourceId);
      op.actors=carriers.map(c=>c.id);
      const activity=op.activity ||= {vision:0,harvest:0,loadedTravel:0,unloading:0};
      if(!Game.rooms[op.room])activity.vision++;
      for(const c of carriers)if(c.store.energy){
        if(c.room.name===home)activity.unloading++;
        else if(c.memory.working || !c.store.getFreeCapacity())activity.loadedTravel++;
      }
      if(population(home,'remoteMiner',op.room,op.sourceId).some(c=>c.room.name===op.room && c.memory.task==='REMOTE_HARVEST' && c.memory.lastAction===OK))
        activity.harvest++;
      const sample=op.deliverySample;
      if(!sample) op.deliverySample={tick:Game.time,delivered:op.delivered,rate:-1};
      else if(Game.time-sample.tick>=500){
        const rate=(op.delivered-sample.delivered)/(Game.time-sample.tick);
        op.deliverySample={tick:Game.time,from:sample.tick,delivered:op.delivered,rate};
        if(rate>0)op.lastProductive={tick:Game.time,rate};
        op.lastActivity=activity;delete op.activity;
      }
    }
    if(!record.budget)op.netIncome=economics.remoteNet(op);
    const observation = memory.intel[op.room];
    const adjacent = Object.values(Game.map.describeExits(home) || {}).includes(op.room);
    if (Game.rooms[op.room]?.controller?.my) op.retiring=true;
    if(op.retiring) op.reason='RETIRING_SURPLUS';
    else if (ranking.sponsor(memory,op.room)!==home) op.reason='OTHER_SPONSOR';
    else if (!adjacent || !territory.contains(op.room,memory.block)) op.reason = 'INVALID_REMOTE_BOUNDARY';
    else if (!canMine) op.reason = 'WAIT_HOME_CAPACITY';
    else if (!observation || Game.time-observation.lastSeen > 500) op.reason = 'STALE_INTEL';
    else if (observation.kind !== 'controller' || !intel.safe(observation,(colony.controller.owner && colony.controller.owner.username || ''))) op.reason = 'UNSAFE_REMOTE';
    else if (!observation.sources || !observation.sources.some(s => s.id === op.sourceId && s.slots.length)) op.reason = 'SOURCE_UNAVAILABLE';
    else {
      const source=observation.sources.find(s=>s.id===op.sourceId);
      if(source && anchor && (Game.time-op.checked>=config.intervals.remoteRoute || !op.delivered)){
        const route=currentRoute(colony,anchor,op,observation,source,record,memory);
        if(route && route!==op){
          Object.assign(op,route);
          if(checkedPaths.get(op)?.tick===Game.time && checkedPaths.get(op)?.distance===null && runtime.optionalWorkAllowed())
            require('operations.passage').propose(memory,{home,room:op.room,x:source.x,y:source.y,range:1,kind:'mine',id:source.id});
        }
      }
      op.reason = op.routeValid === false ? 'NO_ECONOMIC_ROUTE' : 'ACTIVE';
    }
    const source=Game.rooms[op.room]?.find(FIND_SOURCES).find(s=>s.id===op.sourceId);
    const miner=population(home,'remoteMiner',op.room,op.sourceId).some(c=>source && c.pos.inRangeTo(source,1));
    const pile=source && Game.rooms[op.room].find(FIND_DROPPED_RESOURCES).reduce((n,r)=>
      n+(r.resourceType===RESOURCE_ENERGY && r.pos.inRangeTo(source,2) ? r.amount : 0),0);
    if(op.reason==='ACTIVE' && miner && (pile||0)>=500)op.backlogSince ??= Game.time;
    else delete op.backlogSince;
    if (op.reason === 'ACTIVE' && source && op.grossIncome)
      require('reporting.signs').track(op, String(op.grossIncome));
    else delete op.signTarget;
    state.reason = op.reason;
  }
  investment.reconcile(colony,record,memory);
  const target=Math.min(config.maxRemoteRooms,record.budget?.remoteTarget ?? 1);
  const active=ops.filter(op=>!op.retiring);
  const budget=record.budget;
  if(colony.hostiles.some(threat.armed)){state.capacityReason='HOME_THREAT';return;}
  const blocked=active.find(op=>op.backlogSince!==undefined && Game.time-op.backlogSince>=100);
  if(blocked && budget?.pressure==='grow'){
    const existing=population(home,'remoteHauler',blocked.room,blocked.sourceId).reduce((sum,c)=>sum+c.getActiveBodyparts(CARRY),0);
    const load=active.reduce((sum,op)=>sum+economics.remoteSpawnLoad(op),colony.workers.reduce((sum,c)=>sum+c.body.length*CREEP_SPAWN_TIME/(CREEP_LIFE_TIME-50),0));
    if((budget.measuredSpawnLoad||0)>=config.maxSpawnUtilization || load+4*CREEP_SPAWN_TIME/(CREEP_LIFE_TIME-blocked.travel)>colony.spawns.length*config.maxSpawnUtilization){state.capacityReason='SPAWN_CAPACITY';return;}
    if(existing>=blocked.carry && Game.time-(state.capacityChanged||0)>=config.remoteResizeInterval && storage && storage.store.getUsedCapacity(RESOURCE_ENERGY)>=require('economy.funding').protectedCash(record)+200){
      blocked.extraCarry=(blocked.extraCarry||0)+2;blocked.carry+=2;state.capacityChanged=Game.time;
    }
    state.capacityReason='IMPROVE_HAULING';return;
  }
  if(canMine && !ops.length && !require('economy.growth').frontier(colony.room,memory).length){
    if(budget)budget.remoteTarget=0;
    state.ranking=[];state.resurvey=[];delete state.candidate;
    state.reason=state.capacityReason='IMPORT_FROM_FRONTIER';return;
  }
  if(budget?.pressure && budget.pressure!=='hold' && Game.time-(budget.pressureSince??Game.time)<500){
    state.capacityReason='OBSERVING_DEMAND';return;
  }
  if(active.length>target && Game.time-(state.capacityChanged||0)>=config.remoteResizeInterval) {
    // Retire the least productive route. Crews return cargo and are not replaced.
    const excess=active.slice().sort((a,b)=>(a.netIncome??6)-(b.netIncome??6)||b.travel-a.travel)[0];
    excess.retiring=true;excess.reason='RETIRING_SURPLUS';state.capacityChanged=Game.time;
  }
  for(let i=ops.length-1;i>=0;i--) if(ops[i].retiring && !require('colony.snapshot').assigned(home).some(c=>c.memory.targetRoom===ops[i].room && c.memory.sourceId===ops[i].sourceId)) ops.splice(i,1);
  state.remote=ops[0];
  if(ops.filter(op=>!op.retiring).length>=target) {state.capacityReason='TARGET_MET';return;}
  if(ops.length && Game.time-(state.capacityChanged||0)<config.remoteResizeInterval) return;
  if (!canMine) {state.reason=state.capacityReason='WAIT_HOME_CAPACITY';return;}
  if (colony.hostiles.some(threat.armed)) {state.reason=state.capacityReason='HOME_THREAT';return;}
  if(record.investment && ops.some(op=>op.sourceId===record.investment?.sourceId)){
    state.capacityReason=record.investment.decision;return;
  }
  if (!runtime.optionalWorkAllowed()) {state.reason=state.capacityReason='DEFERRED_CPU';return;}
  // Bound expensive path searches; keep failed surveys visible without retrying every tick.
  const cpu=require('core.cpu');
  if (!cpu.slot('remoteSurvey',home)) return;
  const result=cpu.track('remoteSurvey:'+home,()=>ranking.survey(colony,memory,ops));
  if(!result){state.capacityReason='DEFERRED_CPU';return;}
  state.surveyedAt=Game.time;
  state.ranking=result.ranking;
  state.resurvey=result.resurvey;
  state.candidate=result.best;
  if(record.investment?.decision==='ROUTE_INTERRUPTED')return;
  if(!result.operation || !result.best){
    if(record.investment && record.investment.decision!=='ROUTE_INTERRUPTED')delete record.investment;
    for(const row of result.ranking.filter(r=>r.travel===null&&r.reason==='NO_ECONOMIC_ROUTE')){
      const source=memory.intel[row.room]?.sources?.find(s=>s.id===row.sourceId);
      if(source)require('operations.passage').propose(memory,{home,room:row.room,x:source.x,y:source.y,range:1,kind:'mine',id:source.id});
    }
    state.reason=state.capacityReason=result.best?.reason ?? 'WAIT_SAFE_ADJACENT_INTEL';
    return;
  }
  if((budget?.measuredSpawnLoad||0)>=config.maxSpawnUtilization){delete record.investment;state.capacityReason='SPAWN_CAPACITY';return;}
  if(memory.claimMission?.target===result.operation.room){delete record.investment;state.capacityReason='CLAIM_COMMITTED';return;}
  if(storage?.my && budget){
    const decision=investment.propose(colony.room,record,memory,result.operation,reservations);
    if(decision!=='FUNDED'){state.capacityReason=decision;return;}
  }
  result.best.reason='ADMITTED';
  ops.push(result.operation);
  state.remote=ops[0];
  state.capacityChanged=Game.time;
  state.reason=state.capacityReason='ACTIVE';
}
/** Called only after local production has no outstanding request. No separate spawn intents.
 * @param {ColonySnapshot} colony @param {BotMemory} memory @param {ColonyRecord} record
 * @returns {SpawnRequest | null}
 */
function request(colony,memory,record) {
  if (Game.cpu.bucket<config.minimumBucket || colony.hostiles.some(threat.armed) || colony.controller.level < 2) return null;
  // Restore vision on an established income route even if the original survey sponsor is underdeveloped.
  const home=colony.room.name, state=record.expansion;
  const survey=require('operations.survey');
  const interrupted=ranking.operations(record).filter(op=>!op.retiring && op.delivered>0 && op.reason==='STALE_INTEL');
  if(interrupted.length&&memory.survey)survey.clean(memory);
  const stale=interrupted.find(op=>
    intel.scoutDestination(memory.intel[op.room],colony.controller.owner?.username || '') &&
    !require('operations.observer').pending(memory,op.room)&&!memory.survey?.leases[op.room] && !Object.values(Game.creeps).some(c=>c.memory.role==='scout'&&c.memory.targetRoom===op.room));
  if(stale && runtime.optionalWorkAllowed() && colony.spawns.length && colony.controller.ticksToDowngrade>=5000){
    const serving=survey.roster(memory);
    if(![...serving.values()].includes(home)&&survey.capacity(serving,survey.schedule(memory).slots.length+1)&&
      require('movement.remote').route(home,stale.room,memory,home,true,memory.survey?.edges))
      return {role:'scout',targetRoom:stale.room,body:[MOVE],priority:10,reason:'RESTORE_MINE_VISION'};
  }
  if (colony.controller.ticksToDowngrade < 5000) return null;
  if (survey.infrastructureBusy(colony.room,record,colony.structures)) return null;
  // Allocate routine scouts after home recovery and strategic construction.
  const surveyAllowed=runtime.optionalWorkAllowed();
  if(!surveyAllowed)record.scoutDeferred=Game.time;
  if (surveyAllowed && survey.wants(home,memory)) {
    return {role:'scout',body:[MOVE],priority:10,reason:'BLOCK_SURVEY'};
  }
  const ops=state && (state.remotes || (state.remote ? [state.remote] : [])) || [];
  const storage=colony.room.storage;
  if(!ops.length || colony.room.energyCapacityAvailable<750 || !colony.spawns.length) return null;
  const missingBuildings = record.layout ? record.layout.buildings.filter(b =>
    !colony.structures.some(s=>s.structureType===b.type && s.pos.x===b.x && s.pos.y===b.y) &&
    colony.structures.filter(s=>s.structureType===b.type && (!('my' in s) || s.my)).length < (CONTROLLER_STRUCTURES[b.type][colony.controller.level] || 0)) : [];
  const roster=require('colony.snapshot').assigned(home);
  const anchor=storage?.my ? storage : colony.spawns[0];
  const pledge=record.investment;
  const held=pledge && (ops.find(op=>op.sourceId===pledge.sourceId) || investment.surveyedPledge(record,memory));
  const expired=pledge && Game.time-Math.min(pledge.checked,pledge.advanced)>CREEP_LIFE_TIME;
  // Resolve each source once. Ownership and both quotes must see the same completed
  // routes even when checking the first source consumes the remaining path budget.
  /** @type {Map<string, RemoteOperation>} */
  const views=new Map();
  /** @param {RemoteOperation} saved */
  function prepare(saved){
    const info=memory.intel[saved.room],source=info?.sources?.find(s=>s.id===saved.sourceId);
    let op=saved;
    if(!saved.delivered && source?.slots.length && info && (saved.reason==='ACTIVE' || saved.incomeBlocked && saved.reason==='NO_ECONOMIC_ROUTE') && !saved.retiring){
      const route=currentRoute(colony,anchor,saved,info,source,record,memory,intel.safe(info,colony.controller.owner?.username || ''));
      if(!route)return;
      op=route;
    }
    views.set(op.sourceId,op);
  }
  if(held && !expired && storage?.my)prepare(held);
  for(const op of ops)if(op!==held || op.delivered && !views.has(op.sourceId))prepare(op);
  const current=Array.from(views.values());
  /** @param {RemoteOperation} op */
  function price(op){
    const plan=bodies.crew(colony.room,op,memory.intel[op.room],record,roster);
    const owner=investment.reservationOwner(record,op,memory,current);
    const quote=investment.quote(colony.room,record,memory,op,owner!==op.sourceId,plan);
    return {plan,owner,quote};
  }
  const heldView=held && views.get(held.sourceId);
  const heldPrice=heldView && storage?.my && !expired ? price(heldView) : undefined;
  if(pledge && heldView && heldPrice){
    const quote=heldPrice.quote;
    if(quote.cost>pledge.remaining || (heldView.reason==='ACTIVE' && !quote.constraint && investment.eligibleRoute(heldView,memory)))
      investment.revalue(colony.room,record,pledge,quote);
  }
  const available=storage?.my && record.budget ? investment.startupCash(colony.room,record) : pledge ? -Infinity : Infinity;
  const authorizedOwners=new Set();
  /** @type {{request:SpawnRequest,productive:boolean}[]} */
  const alternateReservers=[];
  /** @type {SpawnRequest[]} */
  const requests=[];
  for(const saved of ops) {
    const op=views.get(saved.sourceId);
    if(!op || !investment.eligibleRoute(op,memory))continue;
    if(op.reason!=='ACTIVE' || ranking.sponsor(memory,op.room)!==home)continue;
    const established=saved.delivered>0 || roster.some(c=>c.memory.role==='remoteMiner' && c.memory.targetRoom===saved.room && c.memory.sourceId===saved.sourceId);
    if(!established && missingBuildings.some(b=>b.type!==STRUCTURE_WALL && b.type!==STRUCTURE_RAMPART)) continue;
    const observation=memory.intel[saved.room];
    if (!observation || observation.kind !== 'controller' || !intel.safe(observation,colony.controller.owner?.username || '')) continue;
    let plan,owner,startupQuote;
    if(!op.delivered){
      if(colony.controller.level<3 || !observation.sources ||
          !territory.contains(op.room,memory.block) || !Object.values(Game.map.describeExits(home) || {}).includes(op.room))continue;
      if(pledge && (!storage?.my || !heldPrice))continue;
      const priced=saved===held ? heldPrice : price(op);
      if(!priced || priced.quote.constraint)continue;
      ({plan,owner,quote:startupQuote}=priced);
      const other=pledge && pledge.sourceId!==op.sourceId ? pledge.remaining : 0;
      // A junior source cannot treat another unpaid owner's reserver as free. A
      // current pledge or that owner's recorded replacement provision already holds it.
      const covered=owner===op.sourceId || owner===pledge?.sourceId && pledge.reservation>0 ||
        (record.replacementProvisions?.[owner]?.reserver || 0)>=plan.reserveCost;
      if(priced.quote.cost+other+(covered ? 0 : plan.reserveCost)>Math.max(0,available))continue;
    }else{
      plan=bodies.crew(colony.room,op,observation,record,roster);
      owner=investment.reservationOwner(record,op,memory,current);
    }
    const common={targetRoom:op.room,sourceId:op.sourceId,priority:11};
    const {carry,pairs}=plan;
    // Bootstrap transport and production before optional reservation, across all rooms.
    if (carry > 0 && !plan.mining) {
      requests.push({...common,role:'remoteMiner',body:bodies.miner,reason:'REMOTE_SOURCE'});continue;
    }
    if(carry===0){
      if(pairs)requests.push({...common,role:'remoteHauler',body:bodies.hauler(pairs),reason:'REMOTE_TRANSPORT'});
      continue;
    }
    if (plan.mining && plan.reserve) {
      // A startup taking over a shared reservation must price the whole crew as its payer.
      const bill=startupQuote && owner!==op.sourceId ? investment.quote(colony.room,record,memory,op,false,plan) : startupQuote;
      if(!bill?.constraint && investment.canFundReserver(record,op,owner,bill?.cost ?? plan.reserveCost,available)){
        const request={...common,priority:12,role:'reserver',body:bodies.reserver,reason:'REMOTE_RESERVATION'};
        if(owner===op.sourceId){authorizedOwners.add(op.room);requests.push(request);continue;}
        alternateReservers.push({request,productive:op.delivered>0});
      }
    }
    if (carry < op.carry) {
      if (pairs) requests.push({...common,priority:13,role:'remoteHauler',body:bodies.hauler(pairs),reason:'REMOTE_TRANSPORT'});
    }
  }
  alternateReservers.sort((a,b)=>Number(b.productive)-Number(a.productive) ||
    String(a.request.sourceId).localeCompare(String(b.request.sourceId)));
  for(const {request} of alternateReservers)if(!authorizedOwners.has(request.targetRoom)){
    requests.push(request);authorizedOwners.add(request.targetRoom);
  }
  requests.sort((a,b)=>a.priority-b.priority || (a.targetRoom||'').localeCompare(b.targetRoom||''));
  return requests[0] || null;
}

module.exports = {update,request,population};
