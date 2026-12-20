'use strict';
const movement=require('defense.movement');
const territory=require('territory.policy');
const intel=require('territory.intel');
const threat=require('defense.threat');

/** @param {Room} room @param {BotMemory} memory */
function needsGuard(room,memory){
  return room.controller?.my&&room.name!==memory.home&&territory.contains(room.name,memory.block)&&
    !room.find(FIND_STRUCTURES).some(s=>s.structureType===STRUCTURE_TOWER&&s.my);
}

/** Permit the owned destination during combat, but only surveyed safe transit rooms.
 * @param {string} from @param {string} target @param {BotMemory} memory @param {string} username */
function route(from,target,memory,username){
  return Game.map.findRoute(from,target,{routeCallback:name=>
    territory.contains(name,memory.block)&&(name===target||intel.safe(memory.intel[name],username))?1:Infinity});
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
  const candidates=colonies.filter(c=>c.room.energyAvailable>=Math.min(1000,Math.floor(c.room.energyCapacityAvailable/200)*200)&&
    c.room.energyAvailable>=200&&c.spawns.some(s=>!s.spawning)&&
    !c.hostiles.some(threat.armed)&&!Object.values(memory.defense?.rooms||{}).some(i=>i.request?.sponsor===c.room.name));
  const sources=candidates.flatMap(c=>{
    const path=c.room.name===room.name?[]:route(c.room.name,room.name,memory,c.controller.owner?.username||'');
    return Array.isArray(path)?[{c,distance:path.length}]:[];
  }).sort((a,b)=>a.distance-b.distance||a.c.room.name.localeCompare(b.c.room.name));
  const source=sources[0];
  if(!source)return;
  const pairs=Math.min(5,Math.floor(source.c.room.energyAvailable/200));
  const body=[...Array(pairs).fill(MOVE),...Array(pairs).fill(RANGED_ATTACK)];
  const lead=source.distance*50+body.length*CREEP_SPAWN_TIME+25;
  if(guards.some(c=>c.getActiveBodyparts(RANGED_ATTACK)>0&&(c.ticksToLive||0)>lead))return;
  return {role:'spawnGuard',body,priority:2.5,reason:'PROTECT_EXPANSION_ROOM',targetRoom:room.name,sponsor:source.c.room.name};
}

/** @param {Creep} creep @param {BotMemory} memory */
function run(creep,memory){
  if(creep.spawning)return;
  const room=creep.memory.targetRoom&&Game.rooms[creep.memory.targetRoom];
  if(!room||!needsGuard(room,memory)){
    creep.memory.role='defender';delete creep.memory.targetRoom;
    return;
  }
  const spawn=Object.values(Game.spawns).find(s=>s.room.name===room.name);
  const sites=room.find(FIND_MY_CONSTRUCTION_SITES);
  const site=spawn?(sites.find(s=>s.structureType===STRUCTURE_TOWER)||sites[0]):
    sites.find(s=>s.structureType===STRUCTURE_SPAWN);
  const planned=memory.intel[room.name]?.claimSurvey?.site;
  const post=site?.pos||spawn?.pos||(planned?new RoomPosition(planned.x,planned.y,room.name):room.controller?.pos);
  if(!post)return;
  const username=movement.username(creep,memory);
  if(creep.room.name!==room.name){
    const path=route(creep.room.name,room.name,memory,username);
    if(!Array.isArray(path)||!path.length)return;
    const next=path[0].room;
    creep.memory.task='TRAVEL_TO_GUARD_POST';
    creep.memory.lastMove=movement.move(creep,next===room.name?post:new RoomPosition(25,25,next),next===room.name?1:23,memory,true);
    return;
  }
  creep.memory.task=spawn?'GUARD_FIRST_TOWER':'GUARD_FIRST_SPAWN';
  const enemies=room.find(FIND_HOSTILE_CREEPS)
    .sort((a,b)=>post.getRangeTo(a)-post.getRangeTo(b)||a.hits-b.hits||a.id.localeCompare(b.id));
  const shot=enemies.find(enemy=>creep.pos.inRangeTo(enemy,3));
  if(shot&&creep.getActiveBodyparts(RANGED_ATTACK))creep.memory.lastAction=creep.rangedAttack(shot);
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
    if(path?.path.length)creep.memory.lastMove=creep.moveByPath(path.path);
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
  if(path?.path.length)creep.memory.lastMove=creep.moveByPath(path.path);
}
module.exports={plan,run};
