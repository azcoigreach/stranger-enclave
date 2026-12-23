'use strict';
const intel = require('territory.intel');
const movement = require('movement.remote');
const territory = require('territory.policy');
const runtime = require('core.runtime');
const config = require('core.config');
const economics = require('economy.budget');
const ranking = require('operations.ranking');
const threat = require('defense.threat');

/** @param {string} home @param {string} role @param {string} [target] @param {string} [sourceId] */
function population(home,role,target,sourceId) {
  return Object.values(Game.creeps).filter(c => c.memory.home === home && c.memory.role === role &&
    (!target || c.memory.targetRoom === target) && (!sourceId || c.memory.sourceId === sourceId));
}
/** @param {Creep} creep @param {number} travel */
function viable(creep,travel) {
  return creep.spawning || (creep.ticksToLive || 0) > creep.body.length * CREEP_SPAWN_TIME + travel + 20;
}
/** @param {number} pairs @returns {BodyPartConstant[]} */
function carryBody(pairs) {
  /** @type {BodyPartConstant[]} */
  const body = [];
  for (let i=0;i<pairs;i++) body.push(CARRY,MOVE);
  return body;
}
/** @param {RemoteOperation} op */
function startupCost(op){return 750+100*op.carry+(op.reserve && op.reservationShare ? 1300 : 0);}
/** Update state independently of spawn arbitration. One operation per source, bounded by the colony budget.
 * Metrics count resolved transfer events, never accepted intents as deliveries.
 * @param {ColonySnapshot} colony @param {BotMemory} memory @param {ColonyRecord} record
 */
function update(colony,memory,record) {
  const state = record.expansion || (record.expansion = {reason:'WAIT_STORAGE'});
  const home = colony.room.name, storage = colony.room.storage;
  const anchor = storage?.my ? storage : colony.spawns[0];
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
      if (Game.time-op.checked >= 100 && runtime.optionalWorkAllowed()) {
        const source = observation.sources.find(s => s.id === op.sourceId);
        const distance = source && anchor && movement.distance(anchor.pos,new RoomPosition(source.x,source.y,op.room),source.slots);
        if(distance===null&&source)require('operations.passage').propose(memory,{home,room:op.room,x:source.x,y:source.y,range:1,kind:'mine',id:source.id});
        op.routeValid = distance !== null && distance !== undefined && distance <= config.maxRemoteTravel;
        if (source && op.routeValid && distance !== null && distance !== undefined) {
          op.reserve=colony.room.energyCapacityAvailable>=1300;
          op.grossIncome=ranking.income(source,op.reserve);
          op.travel=distance;op.carry=Math.ceil((distance*2+10)*op.grossIncome/CARRY_CAPACITY)+(op.extraCarry||0);
          const sharesReservation=ops.some(peer=>peer!==op && peer.room===op.room && peer.reason==='ACTIVE' && !peer.retiring && peer.reserve);
          op.routeValid=economics.remoteNet({...op,reservationShare:sharesReservation ? 0 : 1,deliverySample:undefined})>=config.minimumRemoteNet;
        }
        op.checked=Game.time;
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
  const target=record.budget ? record.budget.remoteTarget : 1;
  const active=ops.filter(op=>!op.retiring);
  const budget=record.budget;
  if(colony.hostiles.some(threat.armed)){state.capacityReason='HOME_THREAT';return;}
  const blocked=active.find(op=>op.backlogSince!==undefined && Game.time-op.backlogSince>=100);
  if(blocked && budget?.pressure==='grow'){
    const existing=population(home,'remoteHauler',blocked.room,blocked.sourceId).reduce((sum,c)=>sum+c.getActiveBodyparts(CARRY),0);
    const load=active.reduce((sum,op)=>sum+economics.remoteSpawnLoad(op),colony.workers.reduce((sum,c)=>sum+c.body.length*CREEP_SPAWN_TIME/(CREEP_LIFE_TIME-50),0));
    if((budget.measuredSpawnLoad||0)>=config.maxSpawnUtilization || load+4*CREEP_SPAWN_TIME/(CREEP_LIFE_TIME-blocked.travel)>colony.spawns.length*config.maxSpawnUtilization){state.capacityReason='SPAWN_CAPACITY';return;}
    if(existing>=blocked.carry && Game.time-(state.capacityChanged||0)>=config.remoteResizeInterval && storage && storage.store.getUsedCapacity(RESOURCE_ENERGY)>=budget.reserveFloor+200){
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
  for(let i=ops.length-1;i>=0;i--) if(ops[i].retiring && !Object.values(Game.creeps).some(c=>c.memory.home===home && c.memory.targetRoom===ops[i].room && c.memory.sourceId===ops[i].sourceId)) ops.splice(i,1);
  state.remote=ops[0];
  if(ops.filter(op=>!op.retiring).length>=target) {state.capacityReason='TARGET_MET';return;}
  if(ops.length && Game.time-(state.capacityChanged||0)<config.remoteResizeInterval) return;
  if (!canMine) {state.reason=state.capacityReason='WAIT_HOME_CAPACITY';return;}
  if (colony.hostiles.some(threat.armed)) {state.reason=state.capacityReason='HOME_THREAT';return;}
  if (ops.length && (storage?.store.getUsedCapacity(RESOURCE_ENERGY) || 0) < (record.budget ? record.budget.reserveFloor+2000 : 2000)) {state.reason=state.capacityReason='WAIT_STORAGE_RESERVE';return;}
  if (!runtime.optionalWorkAllowed()) {state.reason=state.capacityReason='DEFERRED_CPU';return;}
  // Bound expensive path searches; keep failed surveys visible without retrying every tick.
  if ((Game.time + home.length) % 25 !== 0) return;
  const result=ranking.survey(colony,memory,ops);
  if(!result){state.capacityReason='DEFERRED_CPU';return;}
  state.surveyedAt=Game.time;
  state.ranking=result.ranking;
  state.resurvey=result.resurvey;
  state.candidate=result.best;
  if(!result.operation || !result.best){
    for(const row of result.ranking.filter(r=>r.travel===null&&r.reason==='NO_ECONOMIC_ROUTE')){
      const source=memory.intel[row.room]?.sources?.find(s=>s.id===row.sourceId);
      if(source)require('operations.passage').propose(memory,{home,room:row.room,x:source.x,y:source.y,range:1,kind:'mine',id:source.id});
    }
    state.reason=state.capacityReason=result.best?.reason ?? 'WAIT_SAFE_ADJACENT_INTEL';
    return;
  }
  const startup=startupCost(result.operation);
  if(ops.length && (storage?.store.getUsedCapacity(RESOURCE_ENERGY)||0)<(budget?.reserveFloor||0)+startup){
    state.capacityReason='STARTUP_SHORTFALL';return;
  }
  if((budget?.measuredSpawnLoad||0)>=config.maxSpawnUtilization){state.capacityReason='SPAWN_CAPACITY';return;}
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
  if (!runtime.optionalWorkAllowed() || colony.hostiles.some(threat.armed) || colony.controller.level < 2) return null;
  // Restore vision on an established income route even if the original survey sponsor is underdeveloped.
  const home=colony.room.name, state=record.expansion;
  const scouts=Object.values(Game.creeps).filter(c=>c.memory.role==='scout');
  const stale=ranking.operations(record).find(op=>!op.retiring && op.delivered>0 && op.reason==='STALE_INTEL' &&
    intel.scoutDestination(memory.intel[op.room],colony.controller.owner?.username || '') &&
    !scouts.some(c=>c.memory.home===home || c.memory.targetRoom===op.room));
  if(stale && colony.spawns.length && colony.controller.ticksToDowngrade>=5000)
    return {role:'scout',targetRoom:stale.room,body:[MOVE],priority:10,reason:'RESTORE_MINE_VISION'};
  if (colony.structures.some(s => s.structureType === STRUCTURE_TOWER && s.my && s.store.getFreeCapacity(RESOURCE_ENERGY) > 0)) return null;
  if (colony.controller.ticksToDowngrade < 5000) return null;
  const missingBuildings = record.layout ? record.layout.buildings.filter(b =>
    !colony.structures.some(s=>s.structureType===b.type && s.pos.x===b.x && s.pos.y===b.y) &&
    colony.structures.filter(s=>s.structureType===b.type && (!('my' in s) || s.my)).length < (CONTROLLER_STRUCTURES[b.type][colony.controller.level] || 0)) : [];
  // Keep essential spawn/tower construction ahead of scouting, but ordinary development must not
  // suppress the cheap survey role for an entire creep lifetime (for example while building storage).
  if (missingBuildings.some(b => b.type === STRUCTURE_SPAWN || b.type === STRUCTURE_TOWER)) return null;
  // Only the original home launches the shared block survey.
  if (home === memory.home && Object.keys(Game.map.describeExits(home) || {}).length && !population(home,'scout').some(c => viable(c,50))) {
    return {role:'scout',body:[MOVE],priority:10,reason:'BLOCK_SURVEY'};
  }
  const ops=state && (state.remotes || (state.remote ? [state.remote] : [])) || [];
  const storage=colony.room.storage;
  if(colony.room.energyCapacityAvailable<750 || !colony.spawns.length) return null;
  /** @type {SpawnRequest[]} */
  const requests=[];
  for(const op of ops) {
  if(op.reason!=='ACTIVE' || op.retiring || ranking.sponsor(memory,op.room)!==home) continue;
  // Existing income must survive lengthy barricade work. A new operation still waits for ordinary buildings.
  const established=op.delivered>0 || population(home,'remoteMiner',op.room,op.sourceId).length>0;
  if(op!==ops[0] && !established && record.budget && (storage?.store.getUsedCapacity(RESOURCE_ENERGY)||0)<record.budget.reserveFloor+startupCost(op))continue;
  if(!established && missingBuildings.some(b=>b.type!==STRUCTURE_WALL && b.type!==STRUCTURE_RAMPART)) continue;
  // Spawn arbitration precedes optional state updates; validate today's safety observations directly.
  const observation=memory.intel[op.room];
  if (!observation || Game.time-observation.lastSeen>500 || observation.kind !== 'controller' || !intel.safe(observation,colony.controller.owner && colony.controller.owner.username || '')) continue;
  const assigned = (/** @type {string} */ role) => population(home,role,op.room,role==='reserver' ? undefined : op.sourceId).filter(c => viable(c,op.travel));
  const miners=assigned('remoteMiner'), haulers=assigned('remoteHauler'), reservers=assigned('reserver');
  const capacity=colony.room.energyCapacityAvailable;
  const common={targetRoom:op.room,sourceId:op.sourceId,priority:11};
  const carry=haulers.reduce((sum,c) => sum+c.getActiveBodyparts(CARRY),0);
  // Bootstrap transport and production before optional reservation, across all rooms.
  if (carry > 0 && !miners.length && capacity >= 750) {
    requests.push({...common,role:'remoteMiner',body:[WORK,WORK,WORK,WORK,WORK,MOVE,MOVE,MOVE,MOVE,MOVE],reason:'REMOTE_SOURCE'});continue;
  }
  if(carry===0){
    const pairs=Math.min(op.carry,12,Math.floor(capacity/100));
    if(pairs)requests.push({...common,role:'remoteHauler',body:carryBody(pairs),reason:'REMOTE_TRANSPORT'});
    continue;
  }
  const username=colony.controller.owner?.username;
  const remaining=observation.reservation===username ? Math.max(0,(observation.reservationUntil||0)-Game.time) : 0;
  const lead=Math.max(config.reservationLeadTicks,op.travel+4*CREEP_SPAWN_TIME+20);
  // Hauling demand assumes reserved output. Do not wait to fill that whole fleet
  // before enabling the source output it was sized for. Banked reservation lasts
  // beyond a reserver's lifetime, so replacements follow expiry, not presence alone.
  if (miners.length && op.reserve!==false && !reservers.length && capacity >= 1300 && remaining<=lead) {
    requests.push({...common,priority:12,role:'reserver',body:[CLAIM,CLAIM,MOVE,MOVE],reason:'REMOTE_RESERVATION'});continue;
  }
  if (carry < op.carry) {
    const pairs=Math.min(op.carry-carry,12,Math.floor(capacity/100));
    if (pairs) requests.push({...common,priority:13,role:'remoteHauler',body:carryBody(pairs),reason:'REMOTE_TRANSPORT'});
  }
  }
  requests.sort((a,b)=>a.priority-b.priority || (a.targetRoom||'').localeCompare(b.targetRoom||''));
  return requests[0] || null;
}

module.exports = {update,request,population};
