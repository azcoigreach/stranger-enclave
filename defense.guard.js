'use strict';
const config=require('core.config');
const movement=require('defense.movement');
const territory=require('territory.policy');
const routes=require('territory.routes');
const threat=require('defense.threat');

/** @param {Room} room @param {BotMemory} memory */
function needsGuard(room,memory){
  return room.controller?.my&&room.name!==memory.home&&territory.contains(room.name,memory.block)&&
    !room.find(FIND_STRUCTURES).some(s=>s.structureType===STRUCTURE_TOWER&&s.my);
}

/** @param {Room} room @param {BotMemory} memory */
function guardPost(room,memory){
  const spawn=Object.values(Game.spawns).find(s=>s.room.name===room.name);
  const sites=room.find(FIND_MY_CONSTRUCTION_SITES);
  const site=spawn?(sites.find(s=>s.structureType===STRUCTURE_TOWER)||sites[0]):
    sites.find(s=>s.structureType===STRUCTURE_SPAWN);
  const planned=memory.intel[room.name]?.claimSurvey?.site;
  return {spawn,post:site?.pos||spawn?.pos||(planned?new RoomPosition(planned.x,planned.y,room.name):room.controller?.pos)};
}

/** @param {RoomPosition} origin @param {RoomPosition} post */
function trip(origin,post){
  return [origin.roomName,origin.x,origin.y,post.roomName,post.x,post.y].join('/');
}

/** Permit the owned destination during combat, but only surveyed safe transit rooms.
 * @param {string} from @param {string} target @param {BotMemory} memory @param {string} username */
function route(from,target,memory,username){
  return routes.find(from,target,memory,from,username,'guard');
}

/** @param {ColonySnapshot[]} colonies @param {BotMemory} memory @returns {SpawnRequest|undefined} */
function plan(colonies,memory){
  for(const colony of colonies.slice().sort((a,b)=>a.room.name.localeCompare(b.room.name))){
    if(!needsGuard(colony.room,memory))continue;
    const request=planRoom(colony.room,colonies,memory);
    if(request)return request;
  }
}

/** @param {Room} room @param {ColonySnapshot[]} colonies @param {BotMemory} memory @returns {SpawnRequest|undefined} */
function planRoom(room,colonies,memory){
  if(room.find(FIND_HOSTILE_CREEPS).some(threat.armed))return;
  const guards=Object.values(Game.creeps).filter(c=>c.memory.role==='spawnGuard'&&c.memory.targetRoom===room.name);
  if(guards.some(c=>c.spawning)||Object.values(Game.spawns).some(s=>{
    const pending=s.spawning&&Memory.creeps?.[s.spawning.name];
    return pending?.role==='spawnGuard'&&pending.targetRoom===room.name;
  }))return;
  const {post}=guardPost(room,memory);
  const stranded=guards.filter(c=>c.room.name!==room.name&&post&&c.memory.guardRetry&&
    c.memory.guardRetry.failures>=config.guardLocalAfterFailures&&c.memory.guardRetry.key===trip(c.pos,post));
  // A failed traveler near expiry must not trigger another order from its blocked origin.
  const candidates=colonies.filter(c=>!stranded.some(g=>g.room.name===c.room.name)&&
    c.room.energyAvailable>=Math.min(1000,Math.floor(c.room.energyCapacityAvailable/200)*200)&&
    c.room.energyAvailable>=200&&c.spawns.some(s=>!s.spawning)&&
    !c.hostiles.some(threat.armed)&&!Object.values(memory.defense?.rooms||{}).some(i=>i.request?.sponsor===c.room.name||i.requests?.some(r=>r.sponsor===c.room.name)));
  const sources=candidates.flatMap(c=>{
    const path=c.room.name===room.name?[]:route(c.room.name,room.name,memory,c.controller.owner?.username||'');
    return Array.isArray(path)?[{c,distance:path.length}]:[];
  }).sort((a,b)=>a.distance-b.distance||a.c.room.name.localeCompare(b.c.room.name));
  const source=sources[0];
  if(!source)return;
  const pairs=Math.min(5,Math.floor(source.c.room.energyAvailable/200));
  const body=[...Array(pairs).fill(MOVE),...Array(pairs).fill(RANGED_ATTACK)];
  const lead=source.distance*50+body.length*CREEP_SPAWN_TIME+25;
  // Only a ready local spawn can bypass a stranded guard. Never order a
  // duplicate down the same unverified corridor on the strength of a timeout.
  if(guards.some(c=>c.getActiveBodyparts(RANGED_ATTACK)>0&&(c.ticksToLive||0)>lead&&
    (source.distance!==0||!stranded.includes(c))))return;
  return {role:'spawnGuard',body,priority:2.5,reason:'PROTECT_EXPANSION_ROOM',targetRoom:room.name,sponsor:source.c.room.name};
}

/** @param {Creep} creep @param {BotMemory} memory @param {WorkerTurn} [work] */
function run(creep,memory,work={}){
  if(creep.spawning)return;
  const jobs=work.assignments ||= require('core.assignments').create(memory,work.evacuated);
  if(jobs.taken(creep.name))return;
  const targetRoom=creep.memory.targetRoom;
  const room=targetRoom?Game.rooms[targetRoom]:undefined;
  const eligible=targetRoom&&targetRoom!==memory.home&&territory.contains(targetRoom,memory.block);
  if(!eligible||(room&&!needsGuard(room,memory))){
    jobs.end(creep.name,eligible&&room?.controller?.my?'COMPLETE':'INVALID');
    creep.memory.task='DEFENSE_RESERVE';
    delete creep.memory.guardRetry;
    creep.memory.role='defender';delete creep.memory.targetRoom;
    return;
  }
  const prior=jobs.current(creep.name);
  const since=prior?.type==='GUARD'&&prior.target===targetRoom?prior.missionSince:undefined;
  jobs.mission(creep,'GUARD',targetRoom,since??Game.time);
  const username=movement.username(creep,memory);
  // Missing vision cannot prove a tower or loss of ownership. Approach only
  // on fresh, safe owned intel, without the visible-room combat exception.
  if(!room&&(memory.intel[targetRoom]?.kind!=='owned'||!movement.safe(targetRoom,memory,username))){
    creep.memory.task='GUARD_AWAIT_VISION';return;
  }
  const {post,spawn}=room?guardPost(room,memory):{post:new RoomPosition(25,25,targetRoom),spawn:undefined};
  if(!post)return;
  if(!room||creep.room.name!==room.name){
    creep.memory.task=room?'TRAVEL_TO_GUARD_POST':'GUARD_VERIFY_VISION';
    const key=trip(creep.pos,post);
    const retry=creep.memory.guardRetry;
    const urgent=memory.defense?.rooms[targetRoom]?.lastThreat===Game.time||
      memory.defense?.rooms[creep.room.name]?.lastThreat===Game.time||
      room?.find(FIND_HOSTILE_CREEPS).some(threat.armed)||
      creep.room.find(FIND_HOSTILE_CREEPS).some(threat.armed);
    if(!urgent&&retry?.key===key&&Game.time<retry.next){
      require('core.cpu').hit('tiles','guard.backoff',creep);
      return;
    }
    const result=movement.move(creep,post,room?1:23,memory,!!room);
    creep.memory.lastMove=result;
    if(result===ERR_NO_PATH&&!urgent){
      const failures=retry?.key===key?retry.failures+1:1;
      const {guardRetry,guardRetryMax}=config.intervals;
      const delay=Math.min(guardRetryMax,guardRetry*2**(failures-1));
      creep.memory.guardRetry={key,failures,next:Game.time+delay};
    }else if(result!==ERR_TIRED||retry?.key!==key)delete creep.memory.guardRetry;
    return;
  }
  delete creep.memory.guardRetry;
  creep.memory.task=spawn?'GUARD_FIRST_TOWER':'GUARD_FIRST_SPAWN';
  const enemies=room.find(FIND_HOSTILE_CREEPS)
    .sort((a,b)=>post.getRangeTo(a)-post.getRangeTo(b)||a.hits-b.hits||a.id.localeCompare(b.id));
  const shot=enemies.find(enemy=>creep.pos.inRangeTo(enemy,3));
  if(shot&&creep.getActiveBodyparts(RANGED_ATTACK)){
    creep.memory.lastAction=creep.rangedAttack(shot);
    if(creep.memory.lastAction===OK)require('defense.coverage').fired(memory.defense?.rooms[creep.room.name],creep,shot);
  }
  if(creep.hits<creep.hitsMax&&enemies.some(e=>threat.armed(e)&&creep.pos.inRangeTo(e,e.getActiveBodyparts(RANGED_ATTACK)?4:2))){
    creep.memory.task='GUARD_WITHDRAW';
    creep.memory.lastMove=movement.disengage(creep,enemies,post);
    return;
  }
  const target=enemies[0];
  if(target&&creep.pos.getRangeTo(post)!==0){
    creep.memory.task='INTERCEPT_ROOM_INTRUDER';
    // Close to firing range first. Against a scout, leave one tile of margin
    // so it cannot run past us and immediately escape the next shot.
    const range=creep.pos.inRangeTo(target,3)&&!target.getActiveBodyparts(ATTACK)?2:3;
    if(creep.fatigue||creep.pos.inRangeTo(target,range))return;
    const path=movement.path(creep.pos,target.pos,range,memory,username,true,false,undefined,post);
    if(path?.path.length)creep.memory.lastMove=require('core.cpu').probe('intent','guard.moveByPath',()=>creep.moveByPath(path.path),undefined,creep);
    return;
  }
  if(creep.pos.getRangeTo(post)===1)return;
  // Never park or route across the guarded tile: any creep there blocks build intents.
  const goals=[];
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
    const x=post.x+dx,y=post.y+dy;
    if((dx||dy)&&x>0&&x<49&&y>0&&y<49)goals.push({pos:new RoomPosition(x,y,room.name),range:0});
  }
  const path=movement.path(creep.pos,post,1,memory,username,true,false,goals,post);
  if(path?.path.length)creep.memory.lastMove=require('core.cpu').probe('intent','guard.moveByPath',()=>creep.moveByPath(path.path),undefined,creep);
}
module.exports={plan,run};
