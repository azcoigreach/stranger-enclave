'use strict';
const territory = require('territory.policy');
const intel = require('territory.intel');
const yielding=require('movement.yield');
/** @type {Map<string,{tick:number,key:string,path:RoomPosition[]}>} */ const travelPaths=new Map();

/** Route permits never extend the saved block. Unknown rooms are scout-only.
 * @param {string} from @param {string} to @param {BotMemory} memory @param {string} home @param {boolean} scout
 * @param {Record<string,number>} [blockedExits]
 * @returns {Array<{room:string; exit:ExitConstant}> | null}
 */
function route(from, to, memory, home, scout, blockedExits) {
  if (!territory.contains(from,memory.block) || !territory.contains(to,memory.block)) return null;
  if (from === to) return [];
  const username = scout ? intel.username() : memory.intel[home]?.owner || '';
  const allowed = (/** @type {string} */ name) => {
    if (!territory.contains(name,memory.block)) return false;
    if (name === home && (!scout || Game.rooms[home]?.controller?.my)) return true;
    const info = memory.intel[name];
    if (scout && name === to) return intel.scoutDestination(info,username);
    if (scout) return !info || intel.safe(info,username,false);
    return (name === to || name === from) && intel.safe(info,username);
  };
  const path = Game.map.findRoute(from,to,{routeCallback:(name,previous) =>
    allowed(name) && !(blockedExits && blockedExits[previous+'/'+name]>Game.time) ? 1 : Infinity});
  return Array.isArray(path) && path.every(step => allowed(step.room)) ? path : null;
}
/** Resolve the work endpoint from intel even when the crew has yet to provide vision.
 * @param {Creep} creep @param {string} destination @param {BotMemory} memory */
function workGoal(creep,destination,memory){
  const {home,targetRoom,role,sourceId}=creep.memory;
  if(!targetRoom||!memory.intel[targetRoom]?.wallAccess||!['remoteMiner','remoteHauler','reserver'].includes(role||''))return;
  if(destination===home)return Game.rooms[home]?.storage?.pos||Object.values(Game.spawns).find(s=>s.room.name===home)?.pos;
  if(destination!==targetRoom)return;
  const info=memory.intel[targetRoom];
  const point=role==='reserver'?info.controller:info.sources?.find(s=>s.id===sourceId);
  if(point)return new RoomPosition(point.x,point.y,destination);
}
/** Cross toward the work endpoint in walled remotes, or an interior tile for general travel.
 * @param {Creep} creep @param {string} destination @param {BotMemory} memory @param {boolean} scout
 */
function travel(creep,destination,memory,scout = false) {
  const path = route(creep.room.name,destination,memory,creep.memory.home || '',scout,
    scout && creep.memory.task!=='SCOUT_RETREAT' ? {...memory.survey?.edges,...creep.memory.scoutBlockedExits} : undefined);
  if (!path || !path.length) { creep.memory.task = path ? 'AT_DESTINATION' : 'NO_SAFE_ROUTE'; return ERR_NO_PATH; }
  const next = path[0].room;
  if(yielding.held(creep))return OK;
  if(creep.fatigue){creep.memory.moveReason='FATIGUE';return ERR_TIRED;}
  const reopened=require('operations.passage').follow(creep,destination,memory);
  if(reopened!==undefined)return reopened;
  const goal=workGoal(creep,next,memory);
  const target=goal||new RoomPosition(25,25,next),range=goal?1:23;
  return walk(creep,target,range,memory,scout);
}
/** Take one step off an exit. The local search blocks all border tiles.
 * Offset the center so range 24 includes every interior neighbor but excludes the origin.
 * @param {Creep} creep @param {BotMemory} memory */
function enterRoom(creep,memory) {
  const {x,y,roomName}=creep.pos;
  if (!territory.contains(roomName,memory.block)) return ERR_NO_PATH;
  const center=new RoomPosition(x===49 ? 24 : 25,y===49 ? 24 : 25,roomName);
  return walk(creep,center,24,memory);
}
/** @param {Creep} creep @param {RoomPosition} target @param {number} range @param {BotMemory} memory @param {boolean} scout */
function walk(creep,target,range,memory,scout=false){
  const next=target.roomName;
  creep.memory.moveGoal={x:target.x,y:target.y,roomName:next,range,tick:Game.time};
  const key=`${creep.room.name}:${next}/${target.x}/${target.y}/${range}`,saved=travelPaths.get(creep.name);
  /** @param {RoomPosition[]} steps */
  const follow=steps=>{
    const at=steps.findIndex(p=>p.roomName===creep.pos.roomName&&p.x===creep.pos.x&&p.y===creep.pos.y),step=steps[at+1];
    if(!step)return ERR_NOT_FOUND;
    if(step.roomName===creep.room.name){
      const occupants=[...creep.room.find(FIND_CREEPS),...creep.room.find(FIND_POWER_CREEPS),...Object.values(Game.creeps).filter(c=>c.room.name===creep.room.name)];
      if(occupants.some(c=>c!==creep&&c.pos.x===step.x&&c.pos.y===step.y)){
        if(creep.room.controller?.my && yielding.access(creep,step,0,require('colony.snapshot').create(creep.room)) || yielding.pass(creep,step)){
          creep.memory.moveReason='YIELD_TRAFFIC';return OK;
        }
        creep.memory.moveReason='WAIT_TRAFFIC';return ERR_BUSY;
      }
    }
    const result=creep.moveByPath(steps);
    creep.memory.moveReason=result===OK ? 'FOLLOW_ROUTE' : 'PATH_REJECTED';
    return result;
  };
  if(saved && saved.key===key && Game.time-saved.tick<=5){
    const result=follow(saved.path);if(result!==ERR_NOT_FOUND && result!==ERR_BUSY){creep.memory.lastMove=result;return result;}
  }
  travelPaths.delete(creep.name);
  let result=search(creep.pos,target,range,true);
  if(result.incomplete)result=search(creep.pos,target,range);
  if(result.incomplete || !result.path.length){
    if(scout&&creep.memory.role==='scout'&&Game.rooms[next])
      require('operations.passage').propose(memory,{home:creep.memory.home||'',room:next,x:target.x,y:target.y,range:23,kind:'scout',id:'survey/'+next});
    creep.memory.moveReason='NO_COMPLETE_ROUTE';creep.memory.lastMove=ERR_NO_PATH;return ERR_NO_PATH;}
  if(travelPaths.size>=256)travelPaths.clear();
  travelPaths.set(creep.name,{tick:Game.time,key,path:result.path});
  creep.memory.lastMove=follow(result.path);return creep.memory.lastMove;
}
/** Local work movement. A stranded remote crew can backtrack to its sponsor.
 * @param {Creep} creep @param {RoomPosition} target @param {number} range @param {BotMemory} memory
 */
function approach(creep,target,range,memory) {
  if (target.roomName !== creep.room.name || !territory.contains(target.roomName,memory.block)) return ERR_NO_PATH;
  if(creep.room.name===creep.memory.home && creep.room.controller?.my) return require('movement.local').move(creep,target,range,memory.block);
  const home=creep.memory.home;
  if(home&&workGoal(creep,creep.room.name,memory)){
    if(creep.pos.inRangeTo(target,range))return OK;
    const result=walk(creep,target,range,memory);
    // An isolated entrance may require leaving the remote and crossing back
    // through a different exit. Temporary traffic never triggers this recovery.
    if(result===ERR_NO_PATH&&creep.memory.moveReason==='NO_COMPLETE_ROUTE'&&home!==creep.room.name)return travel(creep,home,memory);
    return result;
  }
  return creep.moveTo(target,{range,maxRooms:1,reusePath:3,ignoreCreeps:false});
}
/** Actual terrain route, used before committing a remote. Impassable structures affect the estimate.
 * @param {RoomPosition} origin @param {RoomPosition} target @param {number} range @param {boolean} [occupied] @param {{x:number,y:number}[]} [slots]
 */
function search(origin,target,range,occupied=false,slots) {
  const allowed = new Set([origin.roomName,target.roomName]);
  return PathFinder.search(origin,{pos:target,range},{maxRooms:2,maxOps:20000,plainCost:1,swampCost:5,
    roomCallback:name => {
      if (!allowed.has(name)) return false;
      const matrix = new PathFinder.CostMatrix(), room = Game.rooms[name];
      if (room) {
        for (const s of room.find(FIND_STRUCTURES)) {
          if (s.structureType === STRUCTURE_ROAD) matrix.set(s.pos.x,s.pos.y,1);
          else if (s.structureType !== STRUCTURE_CONTAINER && !(s.structureType === STRUCTURE_RAMPART && (s.my||s.isPublic))) matrix.set(s.pos.x,s.pos.y,255);
        }
        for (const s of [...room.find(FIND_SOURCES),...room.find(FIND_MINERALS)]) matrix.set(s.pos.x,s.pos.y,255);
        if (room.controller) matrix.set(room.controller.pos.x,room.controller.pos.y,255);
        if(occupied)for(const c of [...room.find(FIND_CREEPS),...room.find(FIND_POWER_CREEPS),...Object.values(Game.creeps).filter(c=>c.room.name===name)]){
          if(c.pos.roomName!==origin.roomName||c.pos.x!==origin.x||c.pos.y!==origin.y)matrix.set(c.pos.x,c.pos.y,255);
        }
      }
      else for(const wall of Memory.enclave?.intel[name]?.wallAccess?.walls||[])matrix.set(wall.x,wall.y,255);
      // A recently scouted but invisible room still has known mining obstacles.
      if (slots && name===target.roomName) {
        for(let x=Math.max(0,target.x-1);x<=Math.min(49,target.x+1);x++){
          for(let y=Math.max(0,target.y-1);y<=Math.min(49,target.y+1);y++){
            if(!slots.some(p=>p.x===x && p.y===y)) matrix.set(x,y,255);
          }
        }
      }
      if(origin.roomName===target.roomName){
        // Stepping onto an exit from the interior transfers the creep to another room.
        for(let i=0;i<50;i++){
          matrix.set(0,i,255);matrix.set(49,i,255);matrix.set(i,0,255);matrix.set(i,49,255);
        }
      }
      return matrix;
    }});
}
/** @param {RoomPosition} origin @param {RoomPosition} target @param {{x:number,y:number}[]} [slots] @param {()=>void} [onDeferred] @returns {number|null} */
function distance(origin,target,slots,onDeferred){
  const result=search(origin,target,1,false,slots);
  return result.incomplete || !result.path.length ? require('operations.passage').detourDistance(origin,target,onDeferred) : Math.max(result.cost,result.path.length);
}
/** Keep waiting crews off storage access and narrow work corridors. Parking is
 * disposable plain-coordinate memory; occupied or newly blocked tiles are replaced.
 * @param {Creep} creep @param {RoomPosition} anchor @param {BotMemory} memory @param {boolean} rendezvous */
function park(creep,anchor,memory,rendezvous=false){
  if(yielding.held(creep))return;
  const room=creep.room,terrain=room.getTerrain();
  const structures=[...room.find(FIND_STRUCTURES),...room.find(FIND_MY_CONSTRUCTION_SITES)];
  const blocked=new Set(structures.filter(s=>s.structureType!==STRUCTURE_ROAD&&s.structureType!==STRUCTURE_CONTAINER&&!(s.structureType===STRUCTURE_RAMPART&&'my' in s&&s.my)).map(s=>`${s.pos.x},${s.pos.y}`));
  const natural=[...room.find(FIND_SOURCES),...room.find(FIND_MINERALS),...(room.controller?[room.controller]:[])];
  for(const s of natural)blocked.add(`${s.pos.x},${s.pos.y}`);
  const peers=Object.values(Game.creeps).filter(c=>c!==creep&&c.room.name===room.name);
  const inside=memory.colonies[room.name]?.perimeter?.inside;
  const walk=(/** @type {number} */ x,/** @type {number} */ y)=>x>0&&x<49&&y>0&&y<49&&!(terrain.get(x,y)&TERRAIN_MASK_WALL)&&!blocked.has(`${x},${y}`);
  const enemies=rendezvous ? room.find(FIND_HOSTILE_CREEPS).filter(require('defense.threat').armed) : [];
  const valid=(/** @type {{x:number,y:number,roomName:string}} */ p)=>{
    if(p.roomName!==room.name||!walk(p.x,p.y)||anchor.getRangeTo(p.x,p.y)<3||anchor.getRangeTo(p.x,p.y)>7)return false;
    if(rendezvous && Math.min(p.x,p.y,49-p.x,49-p.y)<3)return false;
    if(enemies.some(c=>c.pos.getRangeTo(p.x,p.y)<=(c.getActiveBodyparts(RANGED_ATTACK)>0?4:2)))return false;
    if(inside&&!inside.includes(p.y*50+p.x))return false;
    if(peers.some(c=>c.pos.x===p.x&&c.pos.y===p.y || c.memory.parkingSpot?.x===p.x&&c.memory.parkingSpot?.y===p.y&&c.memory.parkingSpot?.roomName===room.name))return false;
    if([...natural,...structures.filter(s=>(s.structureType===STRUCTURE_SPAWN||s.structureType===STRUCTURE_STORAGE||s.structureType===STRUCTURE_LINK||s.structureType===STRUCTURE_RAMPART))].some(s=>s.pos.getRangeTo(p.x,p.y)<=2))return false;
    let open=0;for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)if((dx||dy)&&walk(p.x+dx,p.y+dy))open++;
    return open>=5;
  };
  let spot=creep.memory.parkingSpot;
  if(!spot||!valid(spot)){
    const choices=[];
    for(let x=anchor.x-7;x<=anchor.x+7;x++)for(let y=anchor.y-7;y<=anchor.y+7;y++){
      const p={x,y,roomName:room.name};if(valid(p))choices.push(p);
    }
    choices.sort((a,b)=>creep.pos.getRangeTo(a.x,a.y)-creep.pos.getRangeTo(b.x,b.y)||a.x-b.x||a.y-b.y);
    if(rendezvous && choices.length){
      spot=choices.find(p=>creep.pos.getRangeTo(p.x,p.y)===0);
      if(!spot){
        const defense=require('defense.movement');
        const goals=choices.map(p=>({pos:new RoomPosition(p.x,p.y,room.name),range:0}));
        const route=defense.path(creep.pos,anchor,0,memory,defense.username(creep,memory),false,true,goals);
        const end=route?.path[route.path.length-1];
        spot=choices.find(p=>end && p.x===end.x && p.y===end.y);
      }
    }else{
      spot=choices.find(p=>{if(creep.pos.getRangeTo(p.x,p.y)===0)return true;
        const path=creep.pos.findPathTo(p.x,p.y,{range:0,maxRooms:1,maxOps:10000,ignoreCreeps:true}),end=path[path.length-1];
        return end&&end.x===p.x&&end.y===p.y;});
    }
    creep.memory.parkingSpot=spot;
  }
  if(spot){
    const target=new RoomPosition(spot.x,spot.y,spot.roomName);
    if(rendezvous){
      creep.memory.lastMove=require('defense.movement').move(creep,target,0,memory,false,true);
      if(creep.memory.lastMove===ERR_NO_PATH)delete creep.memory.parkingSpot;
    }
    else approach(creep,target,0,memory);
  }
}
module.exports = {route,travel,enterRoom,approach,distance,park};
