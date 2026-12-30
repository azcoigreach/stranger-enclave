'use strict';
const cpu=require('core.cpu');
/** Higher-priority adjacent access can displace owned ranged workers. Reservations are
 * tick-local; the displaced worker cannot overwrite its move later in role execution. */
let tick=-1;
/** @type {Set<string>} */ let heldNames=new Set();
/** @type {Set<string>} */ let reservedTiles=new Set();
/** @type {Map<string,Array<{pos:RoomPosition,owner:Creep}>>} */ const claims=new Map();
/** @type {Map<string,Creep[]>} */ const queues=new Map();
/** @type {Set<string>} */ const waitingAtStorage=new Set();
/** @type {Set<string>} */ const idleHaulers=new Set();
/** Only industry dispatch knows whether the previous task is obsolete. @param {Creep} c */
function idleIndustry(c){reset();idleHaulers.add(c.name);}
function reset() {if(tick!==Game.time){tick=Game.time;idleHaulers.clear();waitingAtStorage.clear();queues.clear();claims.clear();heldNames=new Set();reservedTiles=new Set();}}
/** @param {Creep} creep */
function held(creep) {reset();return heldNames.has(creep.name);}
/** @param {RoomPosition} p */
const key=p=>`${p.roomName}:${p.x},${p.y}`;
/** Protect only assigned destinations and coordinated steps. Rebuild from vision every tick.
 * @param {RoomPosition} pos @param {Creep} owner */
function reserve(pos,owner) {
  reset();
  if (reservedTiles.has(key(pos))) return false;
  reservedTiles.add(key(pos));
  const room = claims.get(pos.roomName) || [];
  room.push({pos,owner});
  claims.set(pos.roomName,room);
  return true;
}

/** @param {Creep} c @param {{x:number,y:number}} p */
function denied(c,p) {
  reset();
  return !!claims.get(c.room.name)?.some(r=>r.owner!==c && r.pos.x===p.x && r.pos.y===p.y);
}

/** Also invalidate native path reuse one step before a protected tile.
 * @param {Creep} c @param {CostMatrix} [matrix] */
function avoid(c,matrix) {
  reset();
  let near=false;
  for (const r of claims.get(c.room.name) || []) if (r.owner!==c) {
    if (matrix) matrix.set(r.pos.x,r.pos.y,255);
    if (c.pos.inRangeTo(r.pos,1)) near=true;
  }
  return near;
}

/** Pending and rejected exchanges cannot reserve a pickup or report a
 * successful move on a second dispatch. @param {Creep} c */
function storageWaiting(c){reset();return waitingAtStorage.has(c.name);}

/** Exchange two occupied tiles only after both roles have attempted their
 * current trips. Check for an arrival before yielding a departure sideways.
 * Register a departure for later arrivals only if travel actually stalls.
 * Return undefined for normal routing, ERR_BUSY while waiting or on a
 * rejected pair, and OK only when the engine accepted both intents.
 * @param {Creep} c @param {'arrival'|'failed'|'check'|'blocked'} phase
 * @returns {OK | ERR_BUSY | undefined} */
function storageQueue(c,phase){
  reset();
  const room=c.room,cm=c.memory,leaving=phase==='check'||phase==='blocked';
  const queue=queues.get(room.name);
  if(phase==='check' && !queue)return;
  if(leaving){
    if(cm.role!=='remoteHauler' || cm.task!=='REMOTE_TRAVEL' || c.store.getUsedCapacity() ||
        cm.moveGoal?.roomName===room.name)return;
  }else if(!(cm.role==='distributor' && cm.task==='DISTRIBUTE_WITHDRAW' && !c.store.energy ||
      cm.role==='hauler' && cm.task==='HAUL_STORAGE_DEPOSIT' && c.store.energy ||
      cm.role==='remoteHauler' && cm.task==='REMOTE_RETURN' && c.store.energy))return;
  const bank=room.storage;
  if(!bank?.my || cm.home!==room.name || !room.controller?.my ||
      c.pos.getRangeTo(bank)!==(leaving?1:2) || bank.isActive?.()===false)return;
  /** @param {Creep} actor */
  const mobile=actor=>!actor.spawning && !actor.fatigue && !actor.memory.evacuation &&
    actor.getActiveBodyparts(MOVE)>0 && !held(actor) && !reservedTiles.has(key(actor.pos)) &&
    actor.pos.x>0 && actor.pos.y>0 && actor.pos.x<49 && actor.pos.y<49;
  if(!mobile(c))return;
  const partner=queue?.find(p=>p.pos.getRangeTo(bank)===(leaving?2:1) && p.pos.inRangeTo(c,1) && mobile(p));
  if(!partner){
    if(phase==='check')return;
    // Avoid a partial native path away from a full storage ring. Only defer
    // to a possible departure when there is no unoccupied approach tile.
    if(phase==='arrival'){
      if((cm.motion?.recoverUntil||0)>=Game.time)return;
      const own=require('colony.snapshot').present(room.name);
      if(!own.some(p=>p.memory.role==='remoteHauler' && p.memory.home===room.name &&
          !p.store.getUsedCapacity() && p.pos.inRangeTo(bank,1) && p.pos.inRangeTo(c,1) && mobile(p)))return;
      if(room.find(FIND_HOSTILE_CREEPS).length)return;
      const terrain=room.getTerrain(),paths=require('movement.cache');
      if(require('planning.grid').neighbors(bank.pos.y*50+bank.pos.x).some(i=>{
        const x=i%50,y=Math.floor(i/50);
        return !(terrain.get(x,y)&TERRAIN_MASK_WALL) && !own.some(p=>p.pos.x===x && p.pos.y===y) &&
          !paths.blocked(room,{x,y});
      }))return;
    }
    if(!queue)queues.set(room.name,[c]);
    else if(!queue.includes(c))queue.push(c);
    if(!leaving)waitingAtStorage.add(c.name);
    if(phase==='arrival'){
      cm.moveReason='WAIT_TRAFFIC';
      cm.lastMove=ERR_BUSY;
      return ERR_BUSY;
    }
    return;
  }
  const colony=require('colony.snapshot').create(room);
  if(colony.hostiles.length || colony.sites.some(s=>(s.pos.inRangeTo(c,0)||s.pos.inRangeTo(partner,0)) &&
      OBSTACLE_OBJECT_TYPES.some(t=>t===s.structureType)))return;
  if(bank.pos.inRangeTo(colony.controller,5) && require('economy.stations').layout(colony).positions.some(p=>
      c.pos.getRangeTo(p.x,p.y)===0 || partner.pos.getRangeTo(p.x,p.y)===0))return;
  const inbound=leaving?partner:c,outbound=leaving?c:partner;
  if(!pairedSteps(inbound,outbound.pos,outbound,inbound.pos))return ERR_BUSY;
  // When arrival ran first, a failed native move may have set a retry delay.
  if(inbound.memory.inaccessible?.id===bank.id)delete inbound.memory.inaccessible;
  return OK;
}

/** Hold both actors through a failed attempt, but publish only accepted destinations.
 * @param {Creep} a @param {RoomPosition} toA @param {Creep} b @param {RoomPosition} toB */
function pairedSteps(a,toA,b,toB){
  hold(a);hold(b);
  /** @param {Creep} actor @param {RoomPosition} dest */
  const step=(actor,dest)=>cpu.probe('intent','yield.move',
    ()=>actor.move(actor.pos.getDirectionTo(dest)),undefined,actor);
  const first=step(a,toA);
  if(first!==OK || step(b,toB)!==OK){
    if(first===OK)a.cancelOrder('move');
    waitingAtStorage.add(a.name);waitingAtStorage.add(b.name);
    a.memory.moveReason=b.memory.moveReason='WAIT_TRAFFIC';
    a.memory.lastMove=b.memory.lastMove=ERR_BUSY;
    return false;
  }
  waitingAtStorage.delete(a.name);waitingAtStorage.delete(b.name);
  reserve(toA,a);reserve(toB,b);
  a.memory.lastMove=b.memory.lastMove=OK;
  a.memory.moveReason=b.memory.moveReason='YIELD_TRAFFIC';
  return true;
}

/** Trade adjacent positions on a checked route, including in a one-wide tunnel.
 * Only the next tick's positions can confirm that both accepted intents resolved.
 * @param {Creep} miner @param {Creep} blocker @param {ColonySnapshot} colony @param {boolean} retry */
function swap(miner,blocker,colony,retry) {
  if ([miner,blocker].some(c=>held(c) || c.spawning || c.memory.evacuation ||
      c.room.name!==c.memory.home || !c.getActiveBodyparts(MOVE))) return 'PROTECTED';
  if (miner.fatigue || blocker.fatigue) return 'FATIGUE';
  if (!miner.pos.inRangeTo(blocker,1) || denied(miner,blocker.pos)) return 'RESERVED';
  const origin=miner.pos;
  const unsafe=origin.x===0 || origin.x===49 || origin.y===0 || origin.y===49 ||
    colony.sites.some(s=>s.pos.inRangeTo(origin,0) && OBSTACLE_OBJECT_TYPES.some(t=>t===s.structureType));
  // If a reciprocal move failed, clear a different free tile on the next attempt.
  // In a tunnel a direct swap remains legal even with no free parking.
  let exit;
  if (retry || unsafe || reservedTiles.has(key(origin))) {
    const blocked=new Set([...colony.sites,...colony.structures,...colony.sources,colony.controller,
      ...colony.room.find(FIND_MINERALS),...colony.room.find(FIND_CREEPS),...colony.room.find(FIND_POWER_CREEPS),
      ...colony.workers].map(o=>key(o.pos)));
    const terrain=colony.room.getTerrain();
    exit=require('planning.grid').neighbors(blocker.pos.y*50+blocker.pos.x)
      .map(i=>colony.room.getPositionAt(i%50,Math.floor(i/50)))
      .find(p=>p && p.x>0 && p.y>0 && p.x<49 && p.y<49 && !(terrain.get(p.x,p.y)&TERRAIN_MASK_WALL) &&
        !blocked.has(key(p)) && !reservedTiles.has(key(p)));
  }
  if (!exit && unsafe) return 'UNSAFE';
  const to=exit || origin;
  if (!reserve(to,blocker)) return 'RESERVED';
  hold(miner);
  hold(blocker);
  miner.memory.task='CLAIM_MINING_SLOT';
  blocker.memory.task='YIELD_MINING_SLOT';
  miner.memory.lastMove=cpu.probe('intent','yield.move',()=>miner.move(miner.pos.getDirectionTo(blocker.pos)),undefined,miner);
  if (miner.memory.lastMove!==OK) return 'REJECTED';
  blocker.memory.lastMove=cpu.probe('intent','yield.move',()=>blocker.move(blocker.pos.getDirectionTo(to)),undefined,blocker);
  return blocker.memory.lastMove!==OK ? 'REJECTED' : exit ? 'YIELD' : 'SWAP';
}

/** @param {Creep} creep @param {RoomPosition} target @param {number} range @param {ColonySnapshot} colony */
function access(creep,target,range,colony) {
  reset();
  if(range>1 || creep.fatigue || !creep.getActiveBodyparts(MOVE) || held(creep) || creep.pos.inRangeTo(target,range))return false;
  const nearby=colony.workers.filter(c=>c!==creep && !c.spawning && !c.fatigue && c.getActiveBodyparts(MOVE)>0 &&
    (c.memory.role==='bootstrap' || c.memory.role==='engineer') && c.pos.inRangeTo(creep,1) && !held(c) &&
    !['EXIT_CONTROLLER','YIELD_CONTROLLER_EXIT'].includes(c.memory.task||''));
  if(!nearby.length)return false;
  const path=creep.pos.findPathTo(target,{range,maxRooms:1,maxOps:1500,ignoreCreeps:true});
  const first=path[0];if(!first)return false;
  const worker=nearby.find(c=>c.pos.x===first.x && c.pos.y===first.y);if(!worker)return false;
  // Only displace a worker doing ranged work, not one harvesting or collecting energy.
  const task=worker.memory.task||'';
  const upgrading=worker.memory.role==='bootstrap' && ['UPGRADE','WAIT_HAUL_DELIVERY','MOVE_UPGRADE_STATION','PREVENT_DOWNGRADE'].includes(task);
  const targetObject=worker.memory.workTarget && [...colony.structures,...colony.sites].find(s=>s.id===worker.memory.workTarget);
  const work=upgrading ? colony.controller : targetObject || (task==='BUILD' ? colony.sites.find(s=>worker.pos.inRangeTo(s,3)) : undefined);
  if(!work || !worker.pos.inRangeTo(work,3))return false;
  const blocked=new Set([...colony.structures,...colony.sites].filter(s=>s.structureType!==STRUCTURE_ROAD && s.structureType!==STRUCTURE_CONTAINER &&
    !(s.structureType===STRUCTURE_RAMPART && 'my' in s && s.my)).map(s=>key(s.pos)));
  for(const s of [...colony.sources,colony.controller,...colony.room.find(FIND_MINERALS)])blocked.add(key(s.pos));
  const occupants=colony.room.find(FIND_CREEPS), own=colony.workers;
  const terrain=colony.room.getTerrain(), candidates=[];
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
    const x=worker.pos.x+dx,y=worker.pos.y+dy;
    if((!dx&&!dy)||x<=0||y<=0||x>=49||y>=49||(terrain.get(x,y)&TERRAIN_MASK_WALL))continue;
    const p=colony.room.getPositionAt(x,y);if(!p||blocked.has(key(p))||reservedTiles.has(key(p))||!p.inRangeTo(work,3))continue;
    if([...occupants,...own].some(c=>c!==creep && c!==worker && c.pos.x===x && c.pos.y===y))continue;
    const swap=creep.pos.x===x && creep.pos.y===y;
    // Clear the access approach rather than move one square closer to the same destination.
    if(!swap && p.inRangeTo(target,1))continue;
    candidates.push({p,swap});
  }
  candidates.sort((a,b)=>Number(a.swap)-Number(b.swap)||b.p.getRangeTo(target)-a.p.getRangeTo(target)||a.p.x-b.p.x||a.p.y-b.p.y);
  const choice=candidates[0];if(!choice || reservedTiles.has(key(worker.pos)))return false;
  heldNames.add(creep.name);
  heldNames.add(worker.name);reservedTiles.add(key(choice.p));reservedTiles.add(key(worker.pos));
  worker.memory.yieldUntil=Game.time+5;worker.memory.task='YIELD_ADJACENT_ACCESS';
  worker.memory.lastMove=cpu.probe('intent','yield.move',()=>worker.move(worker.pos.getDirectionTo(choice.p)),undefined,worker);
  creep.memory.lastMove=cpu.probe('intent','yield.move',()=>creep.move(creep.pos.getDirectionTo(worker.pos)),undefined,creep);
  return true;
}
/** Reserve externally coordinated movement against later role intents.
 * @param {Creep} creep */
function hold(creep){reset();heldNames.add(creep.name);}
/** Let mobile travelers pass one another without displacing stationary miners,
 * reservers, fatigued creeps or ranged workers outside their work range.
 * @param {Creep} creep @param {RoomPosition} next @param {RoomPosition} [onward] Following step on a complete remote route. */
function pass(creep,next,onward){
  reset();
  if(held(creep)||creep.fatigue||!creep.getActiveBodyparts(MOVE)||reservedTiles.has(key(next))||!creep.pos.inRangeTo(next,1))return false;
  const own=require('colony.snapshot').present(creep.room.name);
  const other=own.find(c=>c!==creep && c.pos.x===next.x && c.pos.y===next.y);
  if(!other||other.spawning||other.fatigue||held(other)||!other.getActiveBodyparts(MOVE))return false;
  const goal=other.memory.moveGoal;
  // A follower must not replace the leader's outbound move with a sideways step.
  const outbound=creep.memory.moveGoal;
  if(outbound && outbound.tick===Game.time && outbound.roomName!==creep.room.name &&
    goal && goal.roomName===outbound.roomName && Game.time-goal.tick<=2)return false;
  const idleEngineer=other.memory.role==='engineer' &&
    (other.memory.task==='ENGINEER_FUNDING_PAUSE' || other.memory.task==='ENGINEER_RESERVE_PAUSE');
  if(['miner','remoteMiner','reserver'].includes(other.memory.role||''))return false;
  // A stale goal is neither evidence of a job nor permission to move its owner.
  // Only an empty departure on a complete route can ask dispatch for this exception.
  const bank=creep.room.storage;
  const industry=other.memory.role==='industryHauler' && creep.memory.role==='remoteHauler' &&
    creep.memory.task==='REMOTE_TRAVEL' && bank?.my && creep.pos.inRangeTo(bank,1);
  if(industry && (!onward || !idleHaulers.has(other.name) || other.memory.industryJob || goal?.tick===Game.time ||
      next.x===0 || next.y===0 || next.x===49 || next.y===49 ||
      creep.memory.home!==creep.room.name || other.memory.home!==creep.room.name ||
      !creep.room.controller?.my || creep.spawning || creep.memory.evacuation || other.memory.evacuation ||
      creep.store.getUsedCapacity() || other.store.getUsedCapacity() || reservedTiles.has(key(creep.pos)) ||
      outbound?.tick!==Game.time || outbound.roomName===creep.room.name))return false;
  if(!industry && !idleEngineer && (!goal || Game.time-goal.tick>2 ||
    other.pos.inRangeTo(new RoomPosition(goal.x,goal.y,goal.roomName),goal.range)))return false;
  const room=creep.room,terrain=room.getTerrain();
  const blocked=new Set([...room.find(FIND_STRUCTURES),...room.find(FIND_MY_CONSTRUCTION_SITES)].filter(s=>
    s.structureType!==STRUCTURE_ROAD&&s.structureType!==STRUCTURE_CONTAINER&&!(s.structureType===STRUCTURE_RAMPART&&'my' in s&&s.my)).map(s=>key(s.pos)));
  for(const s of [...room.find(FIND_SOURCES),...room.find(FIND_MINERALS),...(room.controller?[room.controller]:[])])blocked.add(key(s.pos));
  if(industry && (blocked.has(key(next)) || room.controller && next.inRangeTo(room.controller,3)))return false;
  const occupants=[...own,...room.find(FIND_CREEPS),...room.find(FIND_POWER_CREEPS)],choices=[];
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
    const x=next.x+dx,y=next.y+dy;if((!dx&&!dy)||x<=0||y<=0||x>=49||y>=49||(terrain.get(x,y)&TERRAIN_MASK_WALL))continue;
    const p=room.getPositionAt(x,y);if(!p||blocked.has(key(p))||reservedTiles.has(key(p)))continue;
    if(occupants.some(c=>c!==other&&c!==creep&&c.pos.x===x&&c.pos.y===y))continue;
    if(industry && (p.inRangeTo(bank,1) || onward && key(p)===key(onward) ||
        room.controller && p.inRangeTo(room.controller,3)))continue;
    choices.push(p);
  }
  if(industry)return !!choices[0] && pairedSteps(other,choices[0],creep,next);
  choices.sort((a,b)=>{
    const swap=Number(a.inRangeTo(creep,0))-Number(b.inRangeTo(creep,0));
    // Park an idle engineer behind the traveler even if its old work goal is stale.
    if(idleEngineer)return -swap || a.x-b.x || a.y-b.y;
    const towardGoal=goal ? a.getRangeTo(goal.x,goal.y)-b.getRangeTo(goal.x,goal.y) : 0;
    return swap || towardGoal || a.x-b.x || a.y-b.y;
  });
  const p=choices[0];if(!p)return false;
  hold(creep);hold(other);reservedTiles.add(key(p));reservedTiles.add(key(next));
  other.memory.lastMove=cpu.probe('intent','yield.move',()=>other.move(other.pos.getDirectionTo(p)),undefined,other);other.memory.moveReason='YIELD_TRANSIT';
  creep.memory.lastMove=cpu.probe('intent','yield.move',()=>creep.move(creep.pos.getDirectionTo(next)),undefined,creep);return true;
}

/** A stationary worker on an obstacle site prevents every builder from working on it.
 * Clear only managed local workers, after their normal movement, inside a safe colony.
 * @param {ColonySnapshot} colony */
function clearSites(colony) {
  if (colony.hostiles.length || !colony.sites.length) return;
  const sites = colony.sites.filter(s=>OBSTACLE_OBJECT_TYPES.some(t=>t===s.structureType));
  const workers = [...colony.workers,...require('industry.stock').crew(colony.room)]
    .filter(c=>c.room.name===colony.room.name && !c.spawning && !c.fatigue && !held(c) && sites.some(s=>s.pos.inRangeTo(c,0)));
  if (!workers.length) return;
  const blocked = new Set([...colony.sites,...colony.structures].filter(s=>s.structureType !== STRUCTURE_ROAD &&
    s.structureType !== STRUCTURE_CONTAINER && !(s.structureType === STRUCTURE_RAMPART && s.my)).map(s=>key(s.pos)));
  for (const o of [...colony.sources,colony.controller,...colony.room.find(FIND_MINERALS),...colony.room.find(FIND_CREEPS),
    ...colony.room.find(FIND_POWER_CREEPS),...colony.workers]) blocked.add(key(o.pos));
  const terrain=colony.room.getTerrain();
  for (const worker of workers) {
    const dest = require('planning.grid').neighbors(worker.pos.y*50+worker.pos.x)
      .map(i=>colony.room.getPositionAt(i%50,Math.floor(i/50)))
      .find(p=>p && p.x>0 && p.y>0 && p.x<49 && p.y<49 && !(terrain.get(p.x,p.y)&TERRAIN_MASK_WALL) &&
        !blocked.has(key(p)) && !reservedTiles.has(key(p)));
    if (dest && cpu.probe('intent','yield.move',()=>worker.move(worker.pos.getDirectionTo(dest)),undefined,worker) === OK) {
      hold(worker); reservedTiles.add(key(dest)); worker.memory.task='CLEAR_CONSTRUCTION_SITE';
    }
  }
}
module.exports={idleIndustry,storageWaiting,storageQueue,reserve,denied,avoid,swap,held,hold,access,pass,clearSites};
