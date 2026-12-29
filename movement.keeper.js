'use strict';
const config=require('core.config');

/** @param {IntelRecord|undefined} info */
function permitted(info){
  return !!info&&info.outpost?.kind==='keeper'&&!!info.outpost.lairs.length&&!!info.outpost.sites.length&&
    !info.npcState?.core&&!info.npcState?.roaming&&!info.npcState?.truncated&&
    !info.scoutTower&&!info.hostiles?.some(p=>p.kind==='invader'||p.kind==='player'&&(p.ranged||p.attack));
}
/** @typedef {{left:number,top:number,right:number,bottom:number}} Zone */
/** @param {KeeperTile} a @param {KeeperTile} b */
function box(a,b=a){
  return {left:Math.min(a.x,b.x),top:Math.min(a.y,b.y),right:Math.max(a.x,b.x),bottom:Math.max(a.y,b.y)};
}
/** @param {KeeperTile} p @param {Zone} z */
function distance(p,z){return Math.max(z.left-p.x,p.x-z.right,z.top-p.y,p.y-z.bottom);}
/** @type {WeakMap<IntelRecord,{tick:number,zones:Zone[],key:string}>} */
const cache=new WeakMap();
/** A missing timer can mean a live guard. Without vision, protect all
 * approaches from each lair to its nearby resources, regardless of timers.
 * @param {IntelRecord|undefined} info */
function field(info){
  if(!info||info.outpost?.kind!=='keeper')return;
  const saved=cache.get(info);
  if(saved?.tick===Game.time)return saved;
  const zones=(info.hostiles||[]).filter(p=>p.kind==='keeper').map(p=>box(p));
  for(const lair of info.outpost.lairs){
    if(info.lastSeen===Game.time&&lair.spawnAt!==undefined&&lair.spawnAt>Game.time+config.intervals.keeperWarning)continue;
    zones.push(box(lair));
    for(const site of info.outpost.sites){
      if(distance(site,box(lair))<=6)zones.push(box(lair,site));
    }
  }
  if(info.lastSeen!==Game.time)for(const site of info.outpost.sites)zones.push(box(site));
  const result={tick:Game.time,zones,key:'K'+zones.map(z=>[z.left,z.top,z.right,z.bottom].join(',')).join(';')};
  cache.set(info,result);
  return result;
}
/** @param {KeeperTile} p @param {Zone[]} zones */
function clearance(p,zones){
  let closest=Infinity;
  for(const z of zones)closest=Math.min(closest,distance(p,z));
  return closest;
}
/** @param {IntelRecord|undefined} info @param {KeeperTile} pos */
function unsafe(info,pos){
  const f=field(info);
  return !!f&&clearance(pos,f.zones)<=4;
}
/** @param {IntelRecord|undefined} info @param {CostMatrix} matrix */
function mask(info,matrix){
  const f=field(info);
  if(!f)return;
  for(const z of f.zones){
    for(let x=Math.max(0,z.left-6);x<=Math.min(49,z.right+6);x++)
      for(let y=Math.max(0,z.top-6);y<=Math.min(49,z.bottom+6);y++){
        const range=distance({x,y},z);
        matrix.set(x,y,Math.max(matrix.get(x,y),range<=4?255:range===5?18:8));
      }
  }
}
/** A normal masked search cannot walk out of a multi-tile danger buffer.
 * Take one legal step that increases clearance, then check vision anew.
 * @param {Creep} c @param {IntelRecord} info */
function escape(c,info){
  const f=field(info);
  if(!f||!unsafe(info,c.pos))return false;
  c.memory.task='SCOUT_EVADE';
  if(c.fatigue){c.memory.moveReason='FATIGUE';c.memory.lastMove=ERR_TIRED;return true;}
  const room=c.room,terrain=room.getTerrain(),current=clearance(c.pos,f.zones);
  const occupied=[...room.find(FIND_CREEPS),...room.find(FIND_POWER_CREEPS),...room.find(FIND_SOURCES),
    ...room.find(FIND_MINERALS),...require('colony.snapshot').present(room.name)];
  const choices=[];
  for(let x=Math.max(1,c.pos.x-1);x<=Math.min(48,c.pos.x+1);x++)
    for(let y=Math.max(1,c.pos.y-1);y<=Math.min(48,c.pos.y+1);y++){
      const p=room.getPositionAt(x,y);
      if(!p||terrain.get(x,y)&TERRAIN_MASK_WALL||require('movement.cache').blocked(room,p)||
        require('movement.yield').denied(c,p)||occupied.some(o=>o.pos.x===x&&o.pos.y===y))continue;
      const margin=clearance(p,f.zones);
      if(margin>current)choices.push({p,margin,swamp:terrain.get(x,y)&2});
    }
  choices.sort((a,b)=>b.margin-a.margin||a.swamp-b.swamp||a.p.y-b.p.y||a.p.x-b.p.x);
  const best=choices[0];
  c.memory.lastMove=best?c.moveByPath([best.p]):ERR_BUSY;
  c.memory.moveReason=best?'FOLLOW_ROUTE':'WAIT_DANGER';
  return true;
}
module.exports={permitted,field,unsafe,mask,escape};
