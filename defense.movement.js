'use strict';
const cpu=require('core.cpu');
const territory=require('territory.policy');
const routes=require('territory.routes');
const intel=require('territory.intel');

/** Never infer our identity from a home controller that may have been captured.
 * @param {Creep} creep @param {BotMemory} memory */
function username(creep,memory){
  const home=memory.intel[creep.memory.home||''];
  return creep.owner?.username||(home?.kind==='owned'?home.owner||'':'');
}

/** Defensive permits are narrow: a safe observed corridor plus the threatened
 * destination for combat, or a threatened origin for evacuation.
 * @param {string} name @param {BotMemory} memory @param {string} username */
function safe(name,memory,username){
  return routes.destination(name,memory)&&safeTransit(name,memory,username);
}
/** @param {string} name @param {BotMemory} memory @param {string} username */
function safeTransit(name,memory,username){
  const info=memory.intel[name];
  return routes.transit(name,memory)&&Boolean(info&&Game.time-info.lastSeen<=25&&
    !info.hostiles?.some(require('defense.threat').armedProfile)&&intel.safe(info,username)&&memory.defense?.rooms[name]?.mode!=='evacuate');
}
/** A threatened endpoint never grants its combat exception to transit rooms.
 * Spawn guards retain their existing surveyed corridor freshness threshold.
 * @param {RoomPosition} origin @param {RoomPosition} target @param {number} range
 * @param {BotMemory} memory @param {string} username @param {boolean} combat @param {boolean} homeRally
 * @param {Array<{pos:RoomPosition,range:number}>} [rallyGoals] @param {RoomPosition} [blockedTile] @param {boolean} [guard] @param {Creep} [actor] */
function path(origin,target,range,memory,username,combat=false,homeRally=false,rallyGoals,blockedTile,guard=false,actor){
  if(!territory.operational(origin.roomName,memory.block)||!routes.destination(target.roomName,memory))return null;
  const ownedRally=homeRally && Game.rooms[target.roomName]?.controller?.my;
  if(!combat&&!ownedRally&&!safe(target.roomName,memory,username))return null;
  const info=memory.intel[target.roomName];
  if(combat&&(!info||info.npc||info.owner&&info.owner!==username||info.reservation&&info.reservation!==username&&(info.reservationUntil||0)>Game.time))return null;
  const local=origin.roomName===target.roomName;
  const permit=(/** @type {string} */ name)=>name===origin.roomName||name===target.roomName||
    !local&&(guard?routes.transit(name,memory)&&intel.safe(memory.intel[name],username):safeTransit(name,memory,username));
  const result=cpu.probe('tiles','defense.path',()=>PathFinder.search(origin,rallyGoals || {pos:target,range},{maxRooms:local?1:16,maxOps:10000,plainCost:2,swampCost:10,
    roomCallback:name=>{
      if(!permit(name))return false;
      const matrix=new PathFinder.CostMatrix(),room=Game.rooms[name];
      if(room){
        for(const s of room.find(FIND_STRUCTURES)){
          if(s.structureType===STRUCTURE_ROAD)matrix.set(s.pos.x,s.pos.y,1);
          else if(s.structureType!==STRUCTURE_CONTAINER&&!(s.structureType===STRUCTURE_RAMPART&&s.my))matrix.set(s.pos.x,s.pos.y,255);
        }
        for(const s of [...room.find(FIND_SOURCES),...room.find(FIND_MINERALS),...(room.controller?[room.controller]:[])])matrix.set(s.pos.x,s.pos.y,255);
        for(const c of [...room.find(FIND_CREEPS),...room.find(FIND_POWER_CREEPS),...require('colony.snapshot').present(name)]){
          if(c.pos.roomName!==origin.roomName||c.pos.x!==origin.x||c.pos.y!==origin.y)matrix.set(c.pos.x,c.pos.y,255);
        }
        if(!combat)for(const hostile of room.find(FIND_HOSTILE_CREEPS).filter(require('defense.threat').armed)){
          const reach=hostile.getActiveBodyparts(RANGED_ATTACK)>0?4:2;
          for(let x=Math.max(0,hostile.pos.x-reach);x<=Math.min(49,hostile.pos.x+reach);x++)
            for(let y=Math.max(0,hostile.pos.y-reach);y<=Math.min(49,hostile.pos.y+reach);y++)matrix.set(x,y,255);
        }
      }
      if(!room)for(const wall of memory.intel[name]?.wallAccess?.walls||[])matrix.set(wall.x,wall.y,255);
      if(blockedTile?.roomName===name)matrix.set(blockedTile.x,blockedTile.y,255);
      return routes.borders(matrix,name,permit);
    }}),()=>JSON.stringify([cpu.point(origin),cpu.point(target),range,combat,homeRally,guard,
      blockedTile && cpu.point(blockedTile),rallyGoals?.map(g=>[cpu.point(g.pos),g.range])]),actor,undefined,origin.roomName);
  return result.incomplete?null:result;
}
/** @param {Creep} creep @param {RoomPosition} target @param {number} range @param {BotMemory} memory @param {boolean} combat @param {boolean} homeRally */
function move(creep,target,range,memory,combat=false,homeRally=false){
  if(creep.fatigue){creep.memory.moveReason='FATIGUE';return ERR_TIRED;}
  if(creep.pos.roomName===target.roomName&&creep.pos.inRangeTo(target,range))return OK;
  if(combat&&creep.memory.role==='defender'&&require('defense.coverage').defer(creep,memory,target)){
    creep.memory.moveReason='WAIT_TRAFFIC';return ERR_BUSY;
  }
  const result=path(creep.pos,target,range,memory,username(creep,memory),combat,homeRally && target.roomName===creep.memory.home,
    undefined,undefined,creep.memory.role==='spawnGuard',creep);
  creep.memory.moveGoal={x:target.x,y:target.y,roomName:target.roomName,range,tick:Game.time};
  if(!result||!result.path.length){creep.memory.moveReason='NO_COMPLETE_ROUTE';return ERR_NO_PATH;}
  creep.memory.moveReason='FOLLOW_ROUTE';return cpu.probe('intent','defense.moveByPath',()=>creep.moveByPath(result.path),undefined,creep);
}
/** @param {Creep} creep @param {RoomPosition} [blockedTile] */
function escapeMatrix(creep,blockedTile){
  const room=creep.room,matrix=new PathFinder.CostMatrix();
  for(const s of room.find(FIND_STRUCTURES)){
    if(s.structureType!==STRUCTURE_ROAD&&s.structureType!==STRUCTURE_CONTAINER&&!(s.structureType===STRUCTURE_RAMPART&&s.my))
      matrix.set(s.pos.x,s.pos.y,255);
  }
  for(const obj of [...room.find(FIND_SOURCES),...room.find(FIND_MINERALS),...(room.controller?[room.controller]:[]),
    ...room.find(FIND_CREEPS),...room.find(FIND_POWER_CREEPS)])matrix.set(obj.pos.x,obj.pos.y,255);
  if(blockedTile)matrix.set(blockedTile.x,blockedTile.y,255);
  for(let i=0;i<50;i++){matrix.set(0,i,255);matrix.set(49,i,255);matrix.set(i,0,255);matrix.set(i,49,255);}
  return matrix;
}
/** @param {Creep} creep @param {Array<{pos:RoomPosition,range:number}>} goals @param {RoomPosition} [blockedTile]
 * @param {boolean} [allowStep] */
function flee(creep,goals,blockedTile,allowStep=false){
  if(creep.fatigue){creep.memory.moveReason='FATIGUE';return ERR_TIRED;}
  delete creep.memory.moveGoal;
  if(goals.every(g=>creep.pos.getRangeTo(g.pos)>=g.range)){creep.memory.moveReason='IN_RANGE';return OK;}
  const matrix=escapeMatrix(creep,blockedTile);
  const result=cpu.probe('tiles','defense.flee',()=>PathFinder.search(creep.pos,goals,{flee:true,maxRooms:1,maxOps:2000,
    roomCallback:name=>name===creep.room.name?matrix:false}),()=>JSON.stringify([cpu.point(creep.pos),goals.map(g=>[cpu.point(g.pos),g.range])]),creep);
  let step=result.incomplete?undefined:result.path[0];
  if(!step && allowStep){
    // A pocket can exclude the final safe tile yet still allow escape from melee.
    const terrain=creep.room.getTerrain();
    const clearance=(/** @type {RoomPosition} */ pos)=>Math.min(...goals.map(g=>pos.getRangeTo(g.pos)-g.range));
    let best=clearance(creep.pos);
    for(let x=Math.max(1,creep.pos.x-1);x<=Math.min(48,creep.pos.x+1);x++){
      for(let y=Math.max(1,creep.pos.y-1);y<=Math.min(48,creep.pos.y+1);y++){
        if(matrix.get(x,y)===255||(terrain.get(x,y)&TERRAIN_MASK_WALL))continue;
        const tile=new RoomPosition(x,y,creep.room.name),margin=clearance(tile);
        if(margin>best && goals.every(g=>tile.getRangeTo(g.pos)>=Math.min(creep.pos.getRangeTo(g.pos),g.range))){
          best=margin;step=tile;
        }
      }
    }
  }
  if(!step){creep.memory.moveReason='NO_COMPLETE_ROUTE';return ERR_NO_PATH;}
  creep.memory.moveGoal={x:step.x,y:step.y,roomName:step.roomName,range:0,tick:Game.time};
  const code=cpu.probe('intent','defense.flee',()=>creep.moveByPath([step]),undefined,creep);
  creep.memory.moveReason=code===OK?'FOLLOW_ROUTE':'PATH_REJECTED';
  return code;
}
/** Leave a full step beyond the reach of every active weapon.
 * @param {Creep} creep @param {Creep[]} enemies @param {RoomPosition} [post] */
function disengage(creep,enemies,post){
  const goals=enemies.filter(require('defense.threat').armed)
    .map(c=>({pos:c.pos,range:c.getActiveBodyparts(RANGED_ATTACK)>0?5:3}));
  return flee(creep,goals,post,true);
}
module.exports={safe,safeTransit,path,move,username,flee,disengage};
