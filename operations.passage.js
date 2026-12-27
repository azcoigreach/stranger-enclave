'use strict';
const cpu=require('core.cpu');
const runtime=require('core.runtime');
const territory=require('territory.policy');
const routes=require('territory.routes');
const intel=require('territory.intel');
const limit=30000;
const bodyCost=750;
/** @typedef {{reason:'WALL';wall:StructureWall;ticks:number;travel:number;walls:string[]}} WallRoute */
/** @typedef {WallRoute | {reason:'DEFERRED'|'NO_PASSAGE'}} WallCheck */
/** @param {BotMemory} m @param {string} name @param {string} home */
function permitted(m,name,home){
  const info=m.intel[name],incident=m.defense?.rooms[name];
  return routes.transit(name,m)&&intel.safe(info,intel.username())&&
    (!incident||incident.mode==='clear')&&!Game.rooms[name]?.controller?.safeMode;
}
/** Only abandoned, finite-hit constructed walls outside owned rooms qualify.
 * @param {StructureWall} wall @param {Room} room @param {BotMemory} m */
function removable(wall,room,m){
  if(!territory.contains(room.name,m.block)||room.controller?.owner||wall.ticksToLive!==undefined||!Number.isFinite(wall.hits)||wall.hits<=0||!Number.isFinite(wall.hitsMax)||wall.effects?.length)return false;
  const record=m.colonies[room.name];
  return ![...(record?.layout?.buildings||[]),...(record?.perimeter?.tiles||[]),...(record?.mature?.buildings||[]),
    ...(record?.perimeterMigration?.legacyWalls||[]),...(record?.perimeterMigration?.conversions||[])]
    .some(p=>p.x===wall.pos.x&&p.y===wall.pos.y);
}
/** @param {Creep} creep */
function power(creep){return creep.body.reduce((n,p)=>n+(p.type===WORK&&p.hits>0?
  DISMANTLE_POWER*(p.boost?/** @type {Record<string,{dismantle?:number}>} */(BOOSTS.work)[p.boost]?.dismantle||1:1):0),0);}
/** @param {RoomPosition} p */
function key(p){return p.roomName+'/'+p.x+'/'+p.y;}
/** Terrain costs are for a mobile, loaded hauler. Ordinary searches ignore temporary traffic.
 * @param {BotMemory} m @param {PassageGoal} g @param {RoomPosition} from @param {RoomPosition} to @param {number} range
 * @param {number} strength @param {Set<string>} excluded @param {Set<string>} [opened] @param {boolean} [occupied] */
function search(m,g,from,to,range,strength,excluded,opened,occupied=false){
  const walls=new Map();
  if(!runtime.optionalWorkAllowed())return {deferred:true,result:{incomplete:true,ops:limit,cost:0,path:/** @type {RoomPosition[]} */([])},barriers:[]};
  const result=PathFinder.search(from,{pos:to,range},{maxOps:limit,maxRooms:64,heuristicWeight:1,plainCost:1,swampCost:5,
    roomCallback:name=>{
      if(!permitted(m,name,g.home))return false;
      const room=Game.rooms[name],matrix=new PathFinder.CostMatrix();
      if(!room){
        for(const p of m.intel[name]?.wallAccess?.walls||[])matrix.set(p.x,p.y,255);
        return routes.borders(matrix,name,next=>territory.operational(next,m.block));
      }
      for(const s of room.find(FIND_STRUCTURES)){
        if(s.structureType===STRUCTURE_ROAD){if(!matrix.get(s.pos.x,s.pos.y))matrix.set(s.pos.x,s.pos.y,1);continue;}
        if(s.structureType===STRUCTURE_CONTAINER||s.structureType===STRUCTURE_RAMPART&&(s.my||s.isPublic))continue;
        let cost=255;
        if(s.structureType===STRUCTURE_WALL&&m.intel[name]?.lastSeen===Game.time&&removable(s,room,m)&&!excluded.has(s.id)){
          walls.set(key(s.pos),s);
          const travel=room.getTerrain().get(s.pos.x,s.pos.y)&TERRAIN_MASK_SWAMP?5:1;
          if(opened?.has(s.id))cost=travel;
          else if(strength>0)cost=Math.min(254,travel+Math.ceil(s.hits/strength));
        }
        matrix.set(s.pos.x,s.pos.y,Math.max(cost,matrix.get(s.pos.x,s.pos.y)));
      }
      for(const obj of [...room.find(FIND_SOURCES),...room.find(FIND_MINERALS),...(room.controller?[room.controller]:[])])
        matrix.set(obj.pos.x,obj.pos.y,255);
      if(occupied)for(const c of [...room.find(FIND_CREEPS),...room.find(FIND_POWER_CREEPS)])
        if(key(c.pos)!==key(from))matrix.set(c.pos.x,c.pos.y,255);
      return routes.borders(matrix,name,next=>territory.operational(next,m.block));
    }});
  const path=result.path,barriers=path.flatMap(p=>{const wall=walls.get(key(p));return wall?[wall]:[];});
  return {result,barriers};
}
/** Prove an ordinary approach impossible without searching the whole sector.
 * Count only natural walls and currently visible constructed walls. Any gap,
 * including a temporarily occupied one, requires the ordinary search.
 * @param {PassageGoal} g */
function sealed(g){
  const room=Game.rooms[g.room],p=room?.controller?.pos;
  if(g.kind!=='access'||g.range!==1||!p||p.x!==g.x||p.y!==g.y)return false;
  const terrain=room.getTerrain(),structures=room.find(FIND_STRUCTURES);
  for(let x=p.x-1;x<=p.x+1;x++)for(let y=p.y-1;y<=p.y+1;y++){
    if(x===p.x&&y===p.y)continue;
    if(x<0||y<0||x>49||y>49)return false;
    if(!(terrain.get(x,y)&TERRAIN_MASK_WALL) &&
       !structures.some(s=>s.structureType===STRUCTURE_WALL&&s.pos.x===x&&s.pos.y===y))return false;
  }
  return true;
}
/** Retry with all entrances and safe transit rooms available. The capped native tile
 * cost orders candidate corridors. Score up to four complete alternatives with
 * actual wall hits and the independently searched return leg.
 * @param {BotMemory} m @param {PassageGoal} g @param {RoomPosition} origin @param {number} strength @param {string[]} [committedWalls]
 * @returns {WallCheck | {reason:'OPEN';distance:number}} */
function plan(m,g,origin,strength,committedWalls){
  const target=new RoomPosition(g.x,g.y,g.room),empty=new Set();
  if(!routes.destination(g.room,m)||!routes.destination(g.home,m)||!permitted(m,g.home,g.home)||!permitted(m,g.room,g.home)||!Game.rooms[g.room]||
    m.intel[g.room]?.lastSeen!==Game.time||!runtime.optionalWorkAllowed())return {reason:'DEFERRED'};
  const direct=sealed(g)?undefined:search(m,g,origin,target,g.range,0,empty).result;
  if(direct && !direct.incomplete){
    if(g.kind!=='access' && direct.path.some(p=>m.intel[p.roomName]?.lastSeen!==Game.time))return {reason:'DEFERRED'};
    const end=direct.path[direct.path.length-1];
    const back=g.kind==='mine'&&end?search(m,g,end,origin,1,0,empty).result:undefined;
    if(back?.incomplete)return {reason:'DEFERRED'};
    return {reason:'OPEN',distance:Math.max(direct.cost,direct.path.length)};
  }
  if(direct && direct.ops>=limit||!strength)return {reason:'DEFERRED'};
  const storage=Game.rooms[g.home]?.storage;
  // Reuse the verified opening across pathfinder tie breaks, replacements and resets.
  // Removing a necessary wall, observing an ordinary route or losing access triggers reassessment.
  /** @type {(ids:string[])=>WallCheck} */
  const evaluate=ids=>{
    const opened=new Set(ids);
    const {result:actual,barriers}=search(m,g,origin,target,g.range,0,empty,opened);
    const first=barriers[0];
    if(actual.incomplete || !first)return {reason:actual.ops>=limit?'DEFERRED':'NO_PASSAGE'};
    const approach=search(m,g,origin,first.pos,1,0,empty).result;
    const end=actual.path[actual.path.length-1];
    const back=g.kind==='mine'&&storage&&end?search(m,g,end,storage.pos,1,0,empty,opened).result:null;
    if([approach,back].some(r=>r?.incomplete&&r.ops>=limit))return {reason:'DEFERRED'};
    if(approach.incomplete || g.kind==='mine' && (!back || back.incomplete || back.cost>require('core.config').maxRemoteTravel))
      return {reason:'NO_PASSAGE'};
    const ticks=actual.cost+(back?.cost||0)+barriers.reduce((n,w)=>n+Math.ceil(w.hits/strength),0);
    return {reason:'WALL',wall:first,ticks,travel:Math.max(actual.cost,actual.path.length),walls:ids};
  };
  if(committedWalls?.length){
    const current=evaluate(committedWalls);
    if(current.reason!=='NO_PASSAGE')return current;
  }
  /** @type {Set<string>[]} */const queue=[new Set()];
  const seen=new Set();
  /** @type {WallRoute|undefined} */let best;
  while(queue.length&&seen.size<4){
    if(!runtime.optionalWorkAllowed())return {reason:'DEFERRED'};
    const exclude=queue.pop();if(!exclude)break;
    const signature=[...exclude].sort().join('/');if(seen.has(signature))continue;seen.add(signature);
    const factor=g.kind==='mine'?2:1;
    const {result,barriers}=search(m,g,origin,target,g.range,strength*factor,exclude);
    if(result.incomplete){if(result.ops>=limit)return {reason:'DEFERRED'};continue;}
    if(!barriers.length||g.kind!=='access'&&result.path.some(p=>!Game.rooms[p.roomName]||m.intel[p.roomName]?.lastSeen!==Game.time))return {reason:'DEFERRED'};

    const candidate=evaluate(barriers.map(w=>w.id));
    if(candidate.reason==='DEFERRED')return candidate;
    if(candidate.reason==='WALL' && (!best || candidate.ticks<best.ticks))best=candidate;
    for(const w of barriers)queue.push(new Set([...exclude,w.id]));
  }
  return best || {reason:'NO_PASSAGE'};
}
/** @param {BotMemory} m @param {PassageGoal} g */
function floor(m,g){
  const record=m.colonies[g.home];
  return g.kind==='access' ? 2*(Game.rooms[g.home]?.energyCapacityAvailable||0)+(record?.claimReserve||0)+(record?.campaignReserve||0)
    : record ? require('economy.funding').protectedCash(record) : 0;
}
/** @param {BotMemory} m @param {PassageGoal} goal */
function propose(m,goal){
  if(!routes.destination(goal.room,m)||!routes.destination(goal.home,m))return;
  const job=m.passage;
  if(job){
    if(job.goal.room===goal.room&&job.goal.home===goal.home&&!job.objectives.includes(goal.id))job.objectives.push(goal.id);
    return;
  }
  const room=Game.rooms[goal.home],budget=m.colonies[goal.home]?.budget;
  const access=goal.kind==='access' ? m.intel[goal.room]?.wallAccess : undefined;
  if(access?.plan?.reason==='BUDGET_EXHAUSTED')return;
  if(!room?.storage?.my||!budget||(goal.kind!=='access' && room.storage.store.energy<floor(m,goal)+bodyCost)||
    !Object.values(Game.rooms).some(r=>permitted(m,r.name,goal.home)&&r.find(FIND_STRUCTURES).some(s=>s.structureType===STRUCTURE_WALL)))return;
  const result=plan(m,goal,room.storage.pos,5*DISMANTLE_POWER);
  if(result.reason==='OPEN'){
    if(access?.plan?.goal===goal.id)delete access.plan;
    m.lastPassage={goal,objectives:[goal.id],opened:0,spent:0,started:Game.time,finished:Game.time,reason:'EXISTING_ROUTE',expected:result.distance};
  }
  if(result.reason!=='WALL')return;
  // Each replacement must travel from the sponsor before contributing WORK.
  const workTicks=CREEP_LIFE_TIME-100-result.travel;
  if(workTicks<=0)return;
  const crews=goal.kind==='access' ? Math.max(1,Math.ceil((result.ticks-result.travel)/workTicks)) : 1;
  const energyBudget=crews*bodyCost;
  const funded=room.storage.store.energy>=floor(m,goal)+energyBudget;
  if(access){
    access.plan={goal:goal.id,wall:result.wall.id,hits:result.wall.hits,energyBudget,reason:funded?'FUNDED':'WAIT_FUNDS'};
  }
  if(!funded || (goal.kind!=='access' && result.ticks>=CREEP_LIFE_TIME-100))return;
  m.passage={goal,objectives:[goal.id],wall:result.wall.id,approach:result.wall.pos,
    walls:result.walls,energyBudget,expected:result.ticks,opened:0,started:Game.time,reason:'FUNDED',spent:0};
}
/** @param {BotMemory} m */
function update(m){
  if(!m.passage && runtime.optionalWorkAllowed()){
    for(const room of Object.values(Game.rooms)){
      const info=m.intel[room.name], access=info?.wallAccess;
      if(!access?.blocked.length || info.lastSeen!==Game.time || (Game.time-access.tick)%require('core.config').intervals.wallProposal!==0)continue;
      for(const goal of access.blocked){
        propose(m,goal);
        if(m.passage)break;
      }
      if(m.passage)break;
    }
  }
  const j=m.passage;if(!j)return;
  const g=j.goal,room=Game.rooms[g.home],store=room?.storage;
  if(!routes.destination(g.room,m)||g.kind==='access' && Game.rooms[g.room]?.controller?.owner){
    const worker=j.worker && Game.creeps[j.worker];if(worker){worker.memory.passageReturn=true;if(worker.memory.role==='passageWorker')worker.memory.role='engineer';}
    delete m.passage;return;
  }
  if(!store?.my||!permitted(m,g.home,g.home)||!permitted(m,g.room,g.home)||!runtime.optionalWorkAllowed()){j.reason='DEFERRED';return;}
  const wall=j.wall ? Game.getObjectById(/** @type {Id<StructureWall>} */(j.wall)) : null;
  let c=j.worker?Game.creeps[j.worker]:undefined;
  if(!c&&!Object.values(Game.spawns).some(s=>j.worker&&s.spawning?.name===j.worker)){
    delete j.worker;
    const spare=Object.values(Game.creeps).filter(b=>b.memory.home===g.home&&!b.spawning&&!b.memory.evacuation&&
      (b.memory.role==='passageWorker'||b.memory.role==='engineer'&&!m.colonies[g.home]?.perimeterMigration&&
        (m.colonies[g.home]?.budget?.engineerWork||0)<1)&&power(b)>0&&(b.ticksToLive||0)>j.expected+50)
      .sort((a,b)=>power(b)-power(a)||a.name.localeCompare(b.name))
      .find(b=>{
        if(!wall||!permitted(m,b.room.name,g.home))return false;
        const path=search(m,g,b.pos,wall.pos,1,0,new Set()).result;
        const work=Math.ceil(wall.hits/power(b));
        return !path.incomplete&&path.cost+work+50<(b.ticksToLive||0)&&
          path.cost+work<=30+j.expected+Math.ceil(wall.hits/(5*DISMANTLE_POWER));
      });
    if(spare){c=spare;j.worker=c.name;}

  }
  const canHire=j.spent+bodyCost<=(j.energyBudget??bodyCost);
  const access=g.kind==='access' ? m.intel[g.room]?.wallAccess : undefined;
  if(!j.worker && !canHire && access && j.wall && (!Game.rooms[g.room] || wall)){
    access.plan={goal:g.id,wall:j.wall,hits:wall?.hits ?? access.plan?.hits,
      energyBudget:j.energyBudget ?? bodyCost,reason:'BUDGET_EXHAUSTED'};
    delete m.passage;
    return;
  }
  // The surveyed wall remains a travel destination while the scout explores elsewhere.
  // Only the worker's fresh observation can authorize dismantling.
  if(g.kind==='access' && j.approach && (!Game.rooms[g.room] || !Game.rooms[j.approach.roomName])){
    j.reason=c?'APPROACH':canHire?'FUNDED':'WORKER_LOST';
    if(c && !c.spawning && !c.memory.evacuation && !require('movement.yield').held(c) && permitted(m,c.room.name,g.home) &&
       store.store.energy>=floor(m,g)){
      const p=j.approach;
      const route=search(m,g,c.pos,new RoomPosition(p.x,p.y,p.roomName),1,0,new Set(),undefined,true).result;
      if(!route.incomplete && route.path.length)c.moveByPath(route.path);
    }
    return;
  }
  // An inconclusive access proof grants no permission to move or dismantle.
  // Keep cancellation, worker accounting and out-of-vision travel above this gate.
  const retry=j.retryPlan;
  if(retry){
    if(Game.time<retry.at && retry.wall===wall?.id &&
      retry.wallCount===access?.walls.length && retry.sealed===sealed(g)){
      j.reason='DEFERRED';
      return;
    }
    delete j.retryPlan;
  }
  // Only reuse an approach for a worker already standing at a single
  // verified opening. Re-prove the local blockage and authorization each tick.
  const adjacent=c && !c.spawning && wall && wall.structureType===STRUCTURE_WALL &&
    c.pos.isNearTo(wall) && wall.pos.roomName===g.room && j.walls?.length===1 && j.walls[0]===wall.id &&
    Math.max(Math.abs(wall.pos.x-g.x),Math.abs(wall.pos.y-g.y))===1 &&
    m.intel[g.room]?.lastSeen===Game.time && removable(wall,Game.rooms[g.room],m) && power(c)>0 && sealed(g);
  const verified=j.verified;
  const reuse=adjacent && verified && verified.wall===wall.id && verified.worker===j.worker &&
    Game.time-verified.tick<require('core.config').intervals.passage;
  const result=reuse ? {reason:/** @type {const} */('WALL'),wall,walls:[wall.id],ticks:j.expected} :
    cpu.track('passage',()=>plan(m,g,store.pos,c?power(c):5*DISMANTLE_POWER,g.kind==='access'?j.walls:undefined));
  if(!reuse){
    delete j.verified;
    if(c && adjacent && result.reason==='WALL' && result.wall.id===wall.id)
      j.verified={tick:Game.time,wall:wall.id,worker:c.name};
  }
  if(result.reason==='OPEN'){
    if(j.wall&&!wall)j.opened++;
    if(c){c.memory.passageReturn=true;if(c.memory.role==='passageWorker')c.memory.role='engineer';}
    m.lastPassage={...j,reason:'OPEN',finished:Game.time};delete m.passage;
    require('operations.ranking').invalidate(store.id);
    for(const op of require('operations.ranking').operations(m.colonies[g.home]))if(op.room===g.room)op.checked=Game.time-require('core.config').intervals.remoteRoute;
    require('operations.survey').reopened(g.room,m);
    if(m.claimRanking)m.claimRanking.tick=Game.time-require('core.config').intervals.ranking;
    if(m.claimDecision?.target===g.room&&m.claimDecision.reason==='ROUTE_OR_SURVEY')m.claimDecision.retry=Game.time;
    return;
  }
  if(result.reason!=='WALL'){
    j.reason=result.reason;
    if(result.reason==='NO_PASSAGE'){
      if(c)c.memory.passageReturn=true;
      delete m.passage;
    }else if(g.kind==='access'){
      j.retryPlan={at:Game.time+require('core.config').intervals.passage,
        wall:wall?.id,wallCount:access?.walls.length,sealed:sealed(g)};
    }
    return;
  }
  if(j.wall!==result.wall.id&&j.wall&&!wall)j.opened++;
  j.wall=result.wall.id;j.approach=result.wall.pos;j.walls=result.walls;j.expected=result.ticks;
  if(access?.plan){access.plan.wall=result.wall.id;access.plan.hits=result.wall.hits;}
  j.reason=c?'APPROACH':canHire?'FUNDED':'WORKER_LOST';
  if(!c||c.spawning||c.memory.evacuation||require('movement.yield').held(c))return;
  const targetWall=result.wall;
  if(!permitted(m,c.room.name,g.home)||!m.colonies[g.home]?.budget||
    store.store.energy<floor(m,g)){j.reason='DEFERRED';return;}
  if(c.pos.isNearTo(targetWall)){j.reason='DISMANTLE';c.dismantle(targetWall);return;}
  const path=search(m,g,c.pos,targetWall.pos,1,0,new Set(),undefined,true).result;
  if(!path.incomplete&&path.path.length)c.moveByPath(path.path);else j.reason='WAIT_TRAFFIC';
}
/** @param {ColonySnapshot} colony @param {BotMemory} m @returns {SpawnRequest|null} */
function request(colony,m){
  const j=m.passage,b=m.colonies[colony.room.name]?.budget;
  if(!j||j.worker||j.spent+bodyCost>(j.energyBudget??bodyCost)||j.reason!=='FUNDED'||j.goal.home!==colony.room.name||colony.hostiles.length||
    !b||b.stored<floor(m,j.goal)+bodyCost||colony.room.energyCapacityAvailable<bodyCost)return null;
  return {role:'passageWorker',body:[WORK,WORK,WORK,WORK,WORK,MOVE,MOVE,MOVE,MOVE,MOVE],priority:8,reason:'OPEN_PASSAGE'};
}
/** Resolve an ordinary trip against its actual endpoint after a shared passage
 * opens. This also allows an alternate entrance through other safe rooms.
 * @param {Creep} creep @param {string} destination @param {BotMemory} m */
function follow(creep,destination,m){
  const g=m.lastPassage?.goal,home=creep.memory.home;
  if(!g||g.home!==home||destination!==g.room&&!(destination===home&&creep.memory.targetRoom===g.room))return;
  const room=Game.rooms[destination];
  const role=creep.memory.role;
  const source=role==='remoteHauler'||role==='remoteMiner'?room?.find(FIND_SOURCES).find(s=>s.id===creep.memory.sourceId):undefined;
  const target=destination===home?room?.storage?.pos:source?.pos||room?.controller?.pos;
  if(!target||!permitted(m,creep.room.name,g.home)||!permitted(m,destination,g.home))return;
  const path=search(m,g,creep.pos,target,1,0,new Set(),undefined,true).result;
  if(!path.incomplete&&path.path.length)return creep.moveByPath(path.path);
}
/** @param {RoomPosition} origin @param {RoomPosition} target @param {()=>void} [onDeferred] */
function detourDistance(origin,target,onDeferred){
  const m=Memory.enclave,g=m?.lastPassage?.goal;
  if(!m||!g||g.home!==origin.roomName||g.room!==target.roomName)return null;
  const trial=search(m,g,origin,target,1,0,new Set());
  if(trial.deferred)onDeferred?.();
  return trial.result.incomplete?null:Math.max(trial.result.path.length,trial.result.cost);
}
module.exports={removable,propose,update,request,plan,follow,detourDistance};
