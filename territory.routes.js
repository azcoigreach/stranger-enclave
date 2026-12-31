'use strict';
const paths=require('movement.cache');
const cpu=require('core.cpu');
const territory=require('territory.policy');
const intel=require('territory.intel');

/** Geography only. No transit room becomes a mission objective.
 * @param {string} name @param {BotMemory} m */
function transit(name,m){
  return territory.operational(name,m.block)&&Game.map.getRoomStatus?.(name)?.status!=='closed';
}
/** @param {string} name @param {BotMemory} m */
function destination(name,m){
  return territory.contains(name,m.block)&&Game.map.getRoomStatus?.(name)?.status!=='closed';
}
/** Return can start in a newly dangerous room. A captured sponsor loses its exception.
 * @param {string} from @param {string} home @param {BotMemory} m */
function canReturn(from,home,m){
  return territory.operational(from,m.block)&&destination(home,m)&&!!Game.rooms[home]?.controller?.my;
}
/** @param {IntelRecord|undefined} info @param {string} user */
function scoutThrough(info,user){return !info||require('operations.risk').allowed(info);}

/** Scout cleanup can follow spawn planning. Keep independent deadlines
 * in their own maps and combine them only when reading a route.
 * @param {BotMemory} m @param {CreepMemory} cm */
function scoutBlocks(m,cm){
  const shared=m.survey?.edges,local=cm.scoutBlockedExits;
  if(!shared)return local;
  if(!local)return shared;
  const blocks={...shared};
  for(const edge in local)blocks[edge]=Math.max(blocks[edge]||0,local[edge]);
  return blocks;
}

/** Stepping onto a border can transfer a creep before PathFinder ever
 * requests the neighboring matrix. Close forbidden sides in this room too.
 * @param {CostMatrix} matrix @param {string} name @param {(next:string)=>boolean} permit */
function borders(matrix,name,permit){
  const {x,y}=territory.coordinates(name);
  const north=!permit(territory.roomName(x,y-1)),south=!permit(territory.roomName(x,y+1));
  const west=!permit(territory.roomName(x-1,y)),east=!permit(territory.roomName(x+1,y));
  for(let i=0;i<50;i++){
    if(north)matrix.set(i,0,255);
    if(south)matrix.set(i,49,255);
    if(west)matrix.set(0,i,255);
    if(east)matrix.set(49,i,255);
  }
  return matrix;
}

/** @typedef {Array<{room:string;exit:ExitConstant}>} Route */
/** @type {Map<string,{tick:number,path:Route}>} */
const cache=new Map();

/** Only the final objective may use a role exception. Recheck each cached
 * transition against current maps and intel, including directed cooldowns.
 * @param {string} from @param {string} to @param {BotMemory} m @param {string} home
 * @param {string} user @param {'scout'|'crew'|'guard'} kind @param {Record<string,number>} [blocked]
 * @param {string} [scoutName]
 * @returns {Route|null} */
function find(from,to,m,home,user,kind,blocked,scoutName){
  const scout=scoutName&&Game.creeps[scoutName];
  const survey=kind==='scout'&&scout&&scout.memory.role==='scout'&&scout.memory.targetRoom===to&&
    m.survey?.leases[to]?.scout===scoutName&&territory.highway(to,m.block)&&transit(to,m);
  if(!territory.operational(from,m.block)||(!survey&&!destination(to,m)))return null;
  if(from===to)return [];
  const allowed=(/** @type {string} */ name,/** @type {string} */ previous)=>{
    if(!transit(name,m)||(blocked?.[previous+'/'+name]||0)>Game.time)return false;
    if(name===to&&(kind==='guard'||name===home&&canReturn(from,home,m)))return true;
    const info=m.intel[name];
    // An orphan may scout foreign territory but cannot retreat to a
    // captured sponsor under its old home assignment.
    if(kind==='scout'&&name===to&&name===home&&info?.owner&&info.owner!==user)return false;
    if(kind==='scout')return name===to?intel.probe(info,user):scoutThrough(info,user);
    return intel.safe(info,user);
  };
  // A detour learned for one crew must not displace another crew's direct route.
  const exclusions=Object.keys(blocked||{}).filter(edge=>(blocked?.[edge]||0)>Game.time).sort();
  const key=[m.block.minX,m.block.minY,from,to,home,user,kind,...exclusions].join('/');
  const saved=cache.get(key);
  if(saved&&Game.time>=saved.tick&&Game.time-saved.tick<require('core.config').intervals.roomRoute&&saved.path.every(({room,exit},i)=>{
    const prev=i?saved.path[i-1].room:from;
    return Game.map.describeExits(prev)?.[exit]===room&&allowed(room,prev);
  })){
    cpu.hit('routes','territory.find',undefined,from);
    return saved.path;
  }
  cache.delete(key);
  const path=cpu.probe('routes','territory.find',()=>Game.map.findRoute(from,to,
    {routeCallback:(name,prev)=>allowed(name,prev)?1:Infinity}),()=>key,undefined,p=>!Array.isArray(p)||p[p.length-1]?.room!==to,from);
  if(!Array.isArray(path)||path[path.length-1]?.room!==to)return null;
  let previous=from;
  for(const step of path){
    const a=territory.coordinates(previous);
    if(!allowed(step.room,previous))return null;
    const b=territory.coordinates(step.room);
    if(Math.abs(a.x-b.x)+Math.abs(a.y-b.y)!==1)return null;
    previous=step.room;
  }
  paths.remember(cache,key,{tick:Game.time,path});
  return path;
}
module.exports={scoutBlocks,borders,transit,destination,canReturn,scoutThrough,find};
