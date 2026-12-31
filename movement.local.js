'use strict';
const paths=require('movement.cache');
const config=require('core.config');
const cpu=require('core.cpu');

const territory = require('territory.policy');
const stations = require('economy.stations');
const snapshot = require('colony.snapshot');
const yielding = require('movement.yield');

/** Disposable short-lived route cache: only paths confirmed to reach work range.
 * @type {Map<string,{tick:number,goal:string,origin:number,waiting:boolean,path:PathStep[]}>} */
const workPaths = new Map();
/** Engineers can cross the whole room for fortification. A partial search may end
 * in a cul-de-sac; never mistake that for a route to the requested work area.
 * @param {Creep} creep @param {RoomPosition} target @param {MoveToOpts} options @param {MoveToOpts} transitOptions @param {MoveToOpts} staticOptions */
function moveToWork(creep,target,options,transitOptions,staticOptions) {
  if(creep.fatigue){creep.memory.moveReason='FATIGUE';return ERR_TIRED;}
  const range=options.range || 0;
  if(creep.pos.inRangeTo(target,range)){creep.memory.moveReason='IN_RANGE';return OK;}
  const goal=`${creep.memory.role}/${target.roomName}:${target.x},${target.y}:${range}`;
  /** Follow a complete geometric route, reacting to occupancy at the next step.
   * A creep elsewhere in a corridor must not freeze travel across the whole room.
   * @param {PathStep[]} path @param {number} start @param {boolean} [cached] */
  const follow=(path,start,cached=false)=>{
    const index=path.findIndex(p=>p.x===creep.pos.x && p.y===creep.pos.y);
    if(index<0&&paths.origin(creep)!==start)return ERR_NOT_FOUND;
    const next=path[index+1];
    if(!next || creep.pos.getRangeTo(next.x,next.y)!==1)return ERR_NOT_FOUND;
    if ((cached && paths.blocked(creep.room,next)) || yielding.denied(creep,next)) return ERR_NOT_FOUND;
    const occupants=[...creep.room.find(FIND_CREEPS),...creep.room.find(FIND_POWER_CREEPS),
      ...snapshot.present(creep.room.name)];
    const blocker=occupants.find(c=>c!==creep && c.pos.x===next.x && c.pos.y===next.y);
    if(blocker){
      const step=creep.room.getPositionAt(next.x,next.y);
      if(step && (yielding.access(creep,step,0,snapshot.create(creep.room)) || yielding.pass(creep,step))){creep.memory.moveReason='YIELD_TRAFFIC';return OK;}
      creep.memory.moveReason='WAIT_TRAFFIC';return ERR_BUSY;
    }
    creep.memory.moveReason='FOLLOW_ROUTE';return cpu.probe('intent','local.moveByPath',()=>creep.moveByPath(path),undefined,creep);
  };
  const saved=workPaths.get(creep.id);
  const waiting=saved && saved.goal===goal && paths.waiting(creep,saved);
  const reusable=saved && !saved.waiting && (options.reusePath || 0)>0 && Game.time-saved.tick<=(options.reusePath || 0);
  if(saved && saved.path.length && saved.goal===goal && Game.time>=saved.tick && (reusable||waiting)){
    const result=follow(saved.path,saved.origin,true);
    if(result===OK)saved.waiting=false;
    if(result!==ERR_NOT_FOUND){
      cpu.hit('tiles','local.work',creep);
      return result;
    }
  }
  const sealed=waiting && !saved.path.length;
  if(!sealed)workPaths.delete(creep.id);
  const complete=(/** @type {PathStep[]} */ path)=>{
    const last=path[path.length-1];return Boolean(last && target.getRangeTo(last.x,last.y)<=range);
  };
  /** @param {MoveToOpts} opts @param {string} mode */
  const search=(opts,mode)=>cpu.probe('tiles','local.work',()=>creep.pos.findPathTo(target,opts),
    ()=>[cpu.point(creep.pos),goal,mode].join('/'),creep,steps=>!complete(steps));
  // If even the static search failed, another occupancy mask cannot
  // improve connectivity. Still test for a newly opened passage each tick.
  let path=sealed?[]:search(options,'normal');
  if(!sealed&&!complete(path))path=search({...options,maxOps:config.movementOps.detour},'extended');
  // Relax only empty reservations before trying a static route.
  if(!sealed&&!complete(path))path=search({...transitOptions,maxOps:config.movementOps.detour},'transit');
  if(!complete(path))path=search({...staticOptions,maxOps:config.movementOps.work,ignoreCreeps:true},'static');
  const origin=paths.origin(creep);
  if(!complete(path)){
    if(!sealed)paths.remember(workPaths,creep.id,{tick:Game.time,goal,path:[],origin,waiting:true});
    creep.memory.moveReason='NO_COMPLETE_ROUTE';return ERR_NO_PATH;
  }
  const code=follow(path,origin);
  paths.remember(workPaths,creep.id,{tick:Game.time,goal,path,origin,waiting:code===ERR_BUSY});
  return code;
}

/** Single movement owner for the bootstrap worker. Room-local paths only; edge tiles
 * are blocked, cached paths expire quickly, and stalled creeps retry with fresh paths.
 * @param {Creep} creep @param {RoomPosition} target @param {number} range @param {BlockBounds} block
 */
function move(creep, target, range, block) {
  return require('core.cpu').measure('movement',()=>execute(creep,target,range,block));
}
/** @param {Creep} creep @param {RoomPosition} target @param {number} range @param {BlockBounds} block */
function execute(creep, target, range, block) {
  if (!territory.contains(creep.room.name, block) || !territory.contains(target.roomName, block) ||
      target.roomName !== creep.room.name || creep.memory.home !== creep.room.name) {
    creep.memory.task = 'MOVEMENT_OUTSIDE_HOME_BLOCKED';
    return ERR_NO_PATH;
  }
  if(yielding.storageWaiting(creep))return ERR_BUSY;
  if(yielding.held(creep)) return OK;
  // Native range-zero paths can append the destination even at cost 255.
  if (!range && yielding.denied(creep,target)) return ERR_BUSY;
  creep.memory.moveGoal={x:target.x,y:target.y,roomName:target.roomName,range,tick:Game.time};
  if(range<=1 && yielding.access(creep,target,range,snapshot.create(creep.room))) return OK;
  const last = creep.memory.motion;
  const inRange=creep.pos.inRangeTo(target,range);
  if(inRange)creep.memory.moveReason='IN_RANGE';
  const stuck = !inRange && last && last.tick === Game.time - 1 && ((last.x === creep.pos.x && last.y === creep.pos.y) || (last.previousX===creep.pos.x && last.previousY===creep.pos.y)) && !creep.fatigue
    ? last.stuck + 1 : 0;
  const recoverUntil=inRange ? 0 : stuck>=2 ? Game.time+100 : last?.recoverUntil || 0;
  creep.memory.motion = { x: creep.pos.x, y: creep.pos.y, previousX:last?.x,previousY:last?.y,recoverUntil,tick: Game.time, stuck };
  const storage=range===1 && creep.room.storage?.pos.inRangeTo(target,0);
  if(storage){
    const status=yielding.storageQueue(creep,'arrival');
    if(status!==undefined)return status;
  }
  const controller = creep.room.controller;
  const carrier = (creep.memory.role === 'hauler' || creep.memory.role === 'distributor' || creep.memory.role === 'engineer' || creep.memory.role === 'remoteHauler') && controller && controller.my;
  const nearFormation = carrier && creep.pos.inRangeTo(controller, 4);
  /** @param {string} roomName @param {CostMatrix} matrix @param {boolean} [occupiedOnly] @param {boolean} [staticRoute] */
  const costs = (roomName,matrix,occupiedOnly=false,staticRoute=false) => {
      if (roomName !== creep.room.name || !territory.contains(roomName, block)) {
        for (let x = 0; x < 50; x++) for (let y = 0; y < 50; y++) matrix.set(x, y, 255);
        return matrix;
      }
      for (let i = 0; i < 50; i++) {
        matrix.set(i, 0, 255); matrix.set(i, 49, 255);
        matrix.set(0, i, 255); matrix.set(49, i, 255);
      }
      yielding.avoid(creep,matrix);
      if (carrier && !staticRoute) stations.blockStations(snapshot.create(creep.room), matrix, occupiedOnly);
      return matrix;
  };
  /** @type {MoveToOpts} */
  const options = {range,maxRooms:1,maxOps:config.movementOps.local,reusePath:stuck>=2 || nearFormation || yielding.avoid(creep) ? 0 : config.intervals.tilePath,
    ignoreCreeps:!carrier && stuck<2,costCallback:costs};
  const result=(creep.memory.role==='engineer' || recoverUntil>=Game.time) ? moveToWork(creep,target,options,{...options,costCallback:(room,matrix)=>costs(room,matrix,true)},
    {...options,ignoreCreeps:true,costCallback:(room,matrix)=>costs(room,matrix,true,true)}) :
    cpu.probe('intent','local.moveTo',()=>creep.moveTo(target,options),
      ()=>[cpu.point(creep.pos),cpu.point(target),range].join('/'),creep);
  if(storage && (result===ERR_NO_PATH || result===ERR_BUSY)){
    const status=yielding.storageQueue(creep,'failed');
    if(status!==undefined)return status;
  }
  creep.memory.lastMove=result;
  return result;
}

module.exports = { move };
