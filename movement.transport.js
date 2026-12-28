'use strict';
const movement=require('movement.remote');
const routes=require('territory.routes');
const intel=require('territory.intel');
const config=require('core.config');
const timing=config.intervals;

/** @param {TransportPoint} p */
function point({x,y,roomName:p}){return {x,y,roomName:p};}
/** @param {TransportPoint} p */
function pos(p){return new RoomPosition(p.x,p.y,p.roomName);}

/** Share only static geometry, never cargo, permissions, fatigue or deadlines.
 * @type {Map<string,{tick:number,segment:string,tiles:Set<number>,end:TransportPoint,road:number,plain:number,swamp:number}>} */
const segments=new Map();
/** @type {Map<string,number>} */
const exhausted=new Map();
/** @type {Map<string,{tick:number,since:number,key:string,roads:Set<number>}>} */
const layouts=new Map();
/** @param {string} name @param {BotMemory} m */
function layout(name,m){
  const old=layouts.get(name);
  if(old?.tick===Game.time)return old;
  const room=Game.rooms[name],roads=new Set();
  const key=room?room.find(FIND_STRUCTURES).map(s=>{
    const tile=s.pos.y*50+s.pos.x;
    if(s.structureType===STRUCTURE_ROAD)roads.add(tile);
    return s.structureType+tile+(s.structureType===STRUCTURE_RAMPART&&(s.my||s.isPublic)?'+':'');
  }).join(','):'unseen/'+m.intel[name]?.wallAccess?.signature;
  // Keep full keys off creep Memory. A global reset starts new evidence
  // and forces one fresh measurement before reusing a persisted quote.
  const since=old&&old.key===key&&old.tick<Game.time?old.since:Game.time;
  const result={tick:Game.time,since,key,roads};layouts.set(name,result);return result;
}
/** @param {RoomPosition} start @param {RoomPosition} target @param {number} range @param {BotMemory} m */
function measure(start,target,range,m){
  const a=layout(start.roomName,m),b=layout(target.roomName,m);
  const segment=[start.roomName,start.x,start.y,target.roomName,target.x,target.y,range].join('/');
  const key=[segment,a.key,b.key].join('/');
  const saved=segments.get(key);
  if(saved&&Game.time>=saved.tick&&Game.time-saved.tick<timing.remoteRoute)return saved;
  if((exhausted.get(key)||0)>Game.time)return;
  const result=movement.search(start,target,range,false,undefined,undefined,config.movementOps.detour);
  const end=result.path[result.path.length-1];
  if(result.incomplete||!end||end.roomName!==target.roomName){
    require('movement.cache').remember(exhausted,key,Game.time+timing.trafficRetry);
    return;
  }
  const tiles=new Set([start.y*50+start.x]);
  let road=0,plain=0,swamp=0;
  for(const step of result.path){
    if(step.roomName===start.roomName)tiles.add(step.y*50+step.x);
    const room=Game.rooms[step.roomName];
    const terrain=room?.getTerrain()||Game.map.getRoomTerrain(step.roomName);
    if((step.roomName===start.roomName?a:b).roads.has(step.y*50+step.x))road++;
    else if(terrain.get(step.x,step.y)&TERRAIN_MASK_SWAMP)swamp++;
    else plain++;
  }
  const data={tick:Game.time,segment,tiles,end:point(end),road,plain,swamp};
  require('movement.cache').remember(segments,key,data);
  return data;
}

/**
 * A search budget cannot diagnose a wall. Independently inspect the inner
 * row behind each visible opening. Even one diagonal escape keeps it open.
 * @param {string} from @param {string} to */
function sealed(from,to){
  const room=Game.rooms[to];
  if(!room)return false;
  const {coordinates}=require('territory.policy'),a=coordinates(from),b=coordinates(to);
  const terrain=room.getTerrain(),blocked=require('movement.cache').blocked;
  const inward=(/** @type {number} */ i,/** @type {number} */ depth)=>({
    x:a.x===b.x?i:a.x<b.x?depth:49-depth,
    y:a.y===b.y?i:a.y<b.y?depth:49-depth
  });
  for(let i=1;i<=48;i++){
    const edge=inward(i,0);
    if(terrain.get(edge.x,edge.y)&TERRAIN_MASK_WALL)continue;
    for(let j=Math.max(1,i-1);j<=Math.min(48,i+1);j++){
      const p=inward(j,1);
      if(!(terrain.get(p.x,p.y)&TERRAIN_MASK_WALL)&&!blocked(room,p))return false;
    }
  }
  return true;
}

/** Each hop starts where the last actually ended. No reverse-path assumption.
 * @param {Creep} c @param {BotMemory} m @param {RoomPosition} start @param {RoomPosition} target
 * @param {boolean} loaded @param {boolean} [escape] @returns {Crossing[]|undefined} */
function leg(c,m,start,target,loaded,escape=false){
  const cm=c.memory,home=cm.home||'',user=intel.username(),moves=c.getActiveBodyparts(MOVE);
  if(!moves)return;
  // @screeps/engine src/processor/intents/movement.js, execute and
  // calcResourcesWeight: zero stored resources means zero CARRY weight.
  // Budget every working CARRY on a loaded leg, even for partial loads.
  const fixed=c.body.filter(p=>p.type!==MOVE&&p.type!==CARRY).length;
  const weight=fixed+(loaded?c.getActiveBodyparts(CARRY):0);
  const route=movement.route(start.roomName,target.roomName,m,home,false,cm.travelBlocked);
  if(!route?.length||route.length>config.transportHops){
    cm.freightStale=start.roomName+'/'+target.roomName;return;
  }
  let at=start;
  const steps=[];
  for(const {room:to,exit} of route){
    const from=at.roomName,edge=from+'/'+to,info=m.intel[to];
    const leavingDanger=escape&&loaded&&c.store.energy>0&&!steps.length&&from===c.room.name;
    if((!leavingDanger&&!intel.safe(m.intel[from],user))||
        !intel.safe(info,user)||Game.map.describeExits(from)?.[exit]!==to){
      cm.freightStale=edge;return;
    }
    const last=to===target.roomName;
    const metric=measure(at,last?target:new RoomPosition(25,25,to),last?1:23,m);
    if(!metric){
      cm.freightStale=edge;
      if(sealed(from,to)){
        const blocked=cm.travelBlocked||={};
        for(const k in blocked)if(blocked[k]<=Game.time)delete blocked[k];
        blocked[edge]=Game.time+timing.transportRetry;
      }
      return;
    }
    const {road,plain,swamp,end}=metric;
    const delay=(/** @type {number} */ cost)=>Math.max(1,Math.ceil(weight*cost/(2*moves)));
    const ticks=road*delay(1)+plain*delay(2)+swamp*delay(10);
    steps.push({segment:metric.segment,from,to,exit,arrival:end,plain,road,swamp,ticks,
      visible:!!Game.rooms[to],expires:info.lastSeen+timing.transportEvidence});
    at=pos(end);
  }
  return steps;
}

/** Only recurring source collectors and child supply can enter this contract.
 * Rates are energy per escort tick and probability of losing a load.
 * @param {Creep} c @param {BotMemory} m @param {RoomPosition} hub @param {RoomPosition} remote
 * @param {{escortRate?:number,lossProbability?:number,expires?:number,amount?:number}} [cost]
 * @returns {TransportQuote|undefined} */
function quote(c,m,hub,remote,cost={}){
  const cm=c.memory,supply=cm.role==='supply',home=hub.roomName;
  if(!supply&&cm.role!=='remoteHauler'||cm.home!==home||cm.targetRoom!==remote.roomName||
      !Game.rooms[home]?.controller?.my||!routes.destination(home,m)||!routes.destination(remote.roomName,m)||
      supply&&!Game.rooms[remote.roomName]?.controller?.my)return;
  const start=c.room.name===home&&supply&&!c.store.energy?hub:c.pos;
  const out=leg(c,m,start,remote,supply);
  if(!out)return;
  const back=leg(c,m,pos(out[out.length-1].arrival),hub,!supply);
  if(!back)return;
  const steps=out.concat(back),congestion=cm.freightWait||0;
  const expires=Math.min(cost.expires??Infinity,...steps.map(s=>s.expires));
  const ticks=steps.reduce((n,s)=>n+s.ticks,timing.transportSlack+congestion)+Math.ceil(c.fatigue/(2*c.getActiveBodyparts(MOVE)));
  if(ticks>=Math.min(c.ticksToLive||0,expires-Game.time))return;
  const body=c.body.reduce((n,p)=>n+BODYPART_COST[p.type],0);
  const replacement=body*ticks/CREEP_LIFE_TIME,escort=ticks*(cost.escortRate||0);
  const repair=steps.reduce((n,s)=>n+s.road,0)*c.body.length*REPAIR_COST;
  const capacity=c.getActiveBodyparts(CARRY)*CARRY_CAPACITY;
  const predicted=Math.min(capacity,cost.amount??capacity);
  const loss=(predicted+body)*Math.max(0,Math.min(1,cost.lossProbability||0));
  return {checked:Game.time,moves:c.getActiveBodyparts(MOVE),capacity,origin:point(start),pickup:point(supply?hub:remote),hub:point(supply?remote:hub),retreat:home,
    loaded:supply?out:back,empty:supply?back:out,expires,congestion,ticks,predicted,replacement,escort,repair,loss,
    net:predicted-replacement-escort-repair-loss};
}

/** Verify the remaining travel, including the opposite direction, at every
 * crossing. Losing vision invalidates the visible proof even before expiry.
 * @param {Creep} c @param {BotMemory} m @param {TransportQuote} q @param {boolean} returning */
function valid(c,m,q,returning){
  const out=c.memory.role==='supply'?q.loaded:q.empty,back=c.memory.role==='supply'?q.empty:q.loaded;
  return remaining(c,m,q,returning?back:out,returning?[]:back);
}

/** @param {Creep} c @param {BotMemory} m @param {CargoRoute} q
 * @param {Crossing[]} line @param {Crossing[]} back @param {number} [beforeDeparture] */
function remaining(c,m,q,line,back,beforeDeparture=0){
  const index=line.findIndex(s=>s.from===c.room.name);
  if(index<0||c.getActiveBodyparts(MOVE)!==q.moves||
     c.getActiveBodyparts(CARRY)*CARRY_CAPACITY!==q.capacity)return false;
  // Retain the full segment time as a conservative bound only while
  // following its measured tiles. A displacement, different entry tile
  // or cache eviction needs a new estimate from the actual position.
  const current=line[index];
  const key=[current.segment,layout(current.from,m).key,layout(current.to,m).key].join('/');
  const geometry=segments.get(key);
  if(!geometry||geometry.tick>q.checked||Game.time-geometry.tick>=timing.remoteRoute||
      !geometry.tiles.has(c.pos.y*50+c.pos.x))return false;
  const steps=line.slice(index).concat(back),user=intel.username();
  const path=movement.route(c.room.name,line[line.length-1].to,m,c.memory.home||'',false,c.memory.travelBlocked);
  if(!path||path.length!==line.length-index||path.some((s,i)=>s.room!==line[index+i].to))return false;
  let ticks=timing.transportSlack+beforeDeparture+Math.ceil(c.fatigue/(2*q.moves));
  for(const s of steps){
    const edge=s.from+'/'+s.to;
    ticks+=s.ticks;
    if(!intel.safe(m.intel[s.from],user)||layout(s.from,m).since>q.checked||layout(s.to,m).since>q.checked||
        !routes.transit(s.to,m)||!intel.safe(m.intel[s.to],user)||Game.map.describeExits(s.from)?.[s.exit]!==s.to||
        (c.memory.travelBlocked?.[edge]||0)>Game.time||s.visible!==!!Game.rooms[s.to]){
      c.memory.freightStale=edge;return false;
    }
  }
  return c.getActiveBodyparts(MOVE)>0&&ticks<Math.min(q.expires-Game.time,c.ticksToLive||0);
}

/** @param {Creep} c @param {BotMemory} m @param {RoomPosition} hub @param {RoomPosition} remote
 * @param {number} [amount] */
function dispatch(c,m,hub,remote,amount){
  const cm=c.memory;
  const q=quote(c,m,hub,remote,{amount});
  if(!q){delete cm.corridor;cm.task='WAIT_ROUND_TRIP';return false;}
  cm.corridor=q;delete cm.freightStale;delete cm.freightWait;return true;
}

/**
 * An actor left on an exit can be transferred right back to the hazard.
 * Secure the receiving side before waiting, unloading or replanning.
 * @param {Creep} c @param {BotMemory} m */
function enterHub(c,m){
  const {home,recoveryHub,targetRoom,role}=c.memory,here=c.room.name;
  if(here!==home&&here!==recoveryHub&&!(role==='supply'&&here===targetRoom))return false;
  if(!c.room.controller?.my||!movement.onBorder(c.pos)||!routes.destination(here,m))return false;
  c.memory.task='ENTER_FREIGHT_HUB';movement.enterRoom(c,m);return true;
}

/** Preserve the existing event-based accounting. Never reassign the source
 * operation to a fallback bank or count an accepted intent as a delivery.
 * @param {Creep} c @param {BotMemory} m @param {Map<string,number>} reservations */
function recover(c,m,reservations){
  const cm=c.memory,here=c.room.name,home=cm.home||'';
  if(!c.store.energy){delete cm.recoveryHub;return false;}
  const user=intel.username();
  const priority=(/** @type {Room} */ r)=>r.name===cm.recoveryHub?0:r.name===home?1:r.name===here?2:3;
  const candidates=Object.values(Game.rooms).filter(r=>r.controller?.my&&r.storage?.my&&
    r.storage.isActive?.()!==false&&routes.destination(r.name,m)&&intel.safe(m.intel[r.name],user)&&
    r.storage.store.getFreeCapacity(RESOURCE_ENERGY)>(reservations.get(r.storage.id)||0))
    .sort((a,b)=>priority(a)-priority(b)||a.name.localeCompare(b.name));
  for(const room of candidates){
    const bank=room.storage;
    if(!bank)continue;
    if(here!==room.name&&!cargoPath(c,m,bank.pos))continue;
    cm.recoveryHub=room.name;cm.task='RECOVER_FREIGHT';
    if(here!==room.name){movement.travel(c,room.name,m,false,bank.pos);return true;}
    const held=reservations.get(bank.id)||0;
    const amount=Math.min(c.store.energy,bank.store.getFreeCapacity(RESOURCE_ENERGY)-held);
    cm.lastAction=c.transfer(bank,RESOURCE_ENERGY,amount);
    if(cm.lastAction===OK)reservations.set(bank.id,held+amount);
    if(cm.lastAction===ERR_NOT_IN_RANGE)movement.approach(c,bank.pos,1,m);
    return true;
  }
  delete cm.recoveryHub;
  cm.task='FREIGHT_STRANDED';
  if(here!==home&&routes.canReturn(here,home,m)&&!Game.rooms[home]?.storage)movement.recall(c,m);
  return true;
}
/** @param {Creep} c @param {BotMemory} m @param {RoomPosition} hub @param {RoomPosition} remote */
function proceed(c,m,hub,remote){
  const cm=c.memory,q=cm.corridor;
  if(cm.moveReason==='WAIT_TRAFFIC')cm.freightWait=Math.min(timing.transportRetry,(cm.freightWait||0)+1);

  const supply=cm.role==='supply';
  if(q&&q.retreat===cm.home&&same(supply?q.hub:q.pickup,remote)&&
      same(supply?q.pickup:q.hub,hub)&&valid(c,m,q,false))return true;
  return dispatch(c,m,hub,remote,c.store.energy||undefined);
}

/**
 * A displaced or redirected load needs its own proof from the actual
 * position. Never treat the original forecast as an observed delivery.
 * @param {TransportPoint} a @param {RoomPosition} b */
function same(a,b){return a.roomName===b.roomName&&a.x===b.x&&a.y===b.y;}

/** @param {Creep} c @param {BotMemory} m @param {RoomPosition} hub */
function returnable(c,m,hub){
  const q=c.memory.corridor;
  if(q&&same(q.hub,hub)&&valid(c,m,q,true))return true;
  return cargoPath(c,m,hub);
}

/** Check the actual pickup side rather than assuming the planned approach
 * reached the same connected component. @param {Creep} c @param {BotMemory} m @param {RoomPosition} hub */
function canLoad(c,m,hub){
  // Pickup uses this turn. A carrier that can still leave immediately
  // may no longer have time to collect and start the return next turn.
  return intel.safe(m.intel[c.room.name],intel.username())&&cargoPath(c,m,hub,1);
}

/** Recheck the empty trip from the actual recipient side. Do not reuse
 * an empty estimate to evacuate a carrier that still has cargo.
 * @param {Creep} c @param {BotMemory} m @param {RoomPosition} hub */
function canDeliver(c,m,hub){
  if(!c.room.controller?.my||!intel.safe(m.intel[c.room.name],intel.username()))return false;
  const back=leg(c,m,c.pos,hub,false);
  return !!back&&fits(c,back);
}

/** @param {Creep} c @param {Crossing[]} back @param {number} [beforeDeparture] */
function fits(c,back,beforeDeparture=0){
  const deadline=Math.min(c.ticksToLive||0,...back.map(s=>s.expires-Game.time));
  const delay=timing.transportSlack+beforeDeparture+Math.ceil(c.fatigue/(2*c.getActiveBodyparts(MOVE)));
  return back.reduce((n,s)=>n+s.ticks,delay)<deadline;
}

/** A loaded evacuation can begin in a room that no longer admits pickups.
 * @param {Creep} c @param {BotMemory} m @param {RoomPosition} hub @param {number} [beforeDeparture] */
function cargoPath(c,m,hub,beforeDeparture=0){
  const prior=c.memory.cargoRoute;
  if(prior&&same(prior.hub,hub)&&remaining(c,m,prior,prior.loaded,[],beforeDeparture))return true;
  delete c.memory.cargoRoute;
  const back=leg(c,m,c.pos,hub,true,c.store.energy>0);
  if(!back||!fits(c,back,beforeDeparture))return false;
  c.memory.cargoRoute={hub:point(hub),checked:Game.time,moves:c.getActiveBodyparts(MOVE),
    capacity:c.getActiveBodyparts(CARRY)*CARRY_CAPACITY,expires:Math.min(...back.map(s=>s.expires)),loaded:back};
  return true;
}
module.exports={quote,enterHub,dispatch,proceed,canLoad,canDeliver,returnable,valid,recover};
