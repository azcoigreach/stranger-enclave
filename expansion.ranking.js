'use strict';
const territory=require('territory.policy');
const intel=require('territory.intel');

/** Survey a compact building footprint with access to controller and mining tiles.
 * @param {Room} room @param {IntelRecord} info @param {boolean} [owned] */
function survey(room,info,owned=false){
  const controller=room.controller;
  if(!controller || controller.my && !owned || !info.sources?.length)return;
  const terrain=room.getTerrain();
  const blocked=new Set([...room.find(FIND_STRUCTURES),...room.find(FIND_SOURCES),...room.find(FIND_MINERALS),...room.find(FIND_CONSTRUCTION_SITES),controller].map(o=>o.pos.y*50+o.pos.x));
  let best,score=-Infinity;
  for(let x=5;x<46;x+=4)for(let y=5;y<46;y+=4){
    if(blocked.has(y*50+x)||terrain.get(x,y)&TERRAIN_MASK_WALL)continue;
    let space=0;
    for(let dx=-2;dx<=2;dx++)for(let dy=-2;dy<=2;dy++)
      if(!blocked.has((y+dy)*50+x+dx)&&!(terrain.get(x+dx,y+dy)&TERRAIN_MASK_WALL))space++;
    const distance=info.sources.reduce((n,s)=>n+Math.max(Math.abs(s.x-x),Math.abs(s.y-y)),0);
    const merit=space-distance/info.sources.length-controller.pos.getRangeTo(x,y)/2;
    if(space>=9&&merit>score){score=merit;best={x,y,space};}
  }
  if(!best)return;
  const anchor=new RoomPosition(best.x,best.y,room.name);
  const goals=[controller.pos,...info.sources.map(s=>new RoomPosition(s.x,s.y,room.name))];
  let travel=0;
  for(const pos of goals){
    const path=PathFinder.search(anchor,{pos,range:1},{maxRooms:1,roomCallback:()=>{
      const matrix=new PathFinder.CostMatrix();for(const cell of blocked)matrix.set(cell%50,Math.floor(cell/50),255);return matrix;
    }});
    if(path.incomplete)return;
    travel+=path.path.length;
  }
  let perimeter=0;
  for(let d=-3;d<=3;d++)for(const [x,y] of [[best.x+d,best.y-3],[best.x+d,best.y+3],...(Math.abs(d)<3?[[best.x-3,best.y+d],[best.x+3,best.y+d]]:[])])
    if(!(terrain.get(x,y)&TERRAIN_MASK_WALL))perimeter++;
  return {...best,travel,perimeter};
}

/** Breadth-first distances through fresh, safe, surveyed rooms including highway transit.
 * @param {BotMemory} memory @param {string} home @param {string} username */
function distances(memory,home,username){
  const dist=new Map([[home,0]]),queue=[home];
  for(let i=0;i<queue.length;i++)for(const next of memory.intel[queue[i]]?.exits||[]){
    if(dist.has(next)||!require('territory.routes').transit(next,memory)||!intel.safe(memory.intel[next],username))continue;
    dist.set(next,(dist.get(queue[i])??0)+1);queue.push(next);
  }
  return dist;
}
/** @param {BotMemory} memory */
function update(memory){
  const homes=Object.keys(Game.rooms).filter(n=>Game.rooms[n].controller?.my && territory.contains(n,memory.block)).sort();
  if(!homes.length)return;
  const username=Game.rooms[homes[0]].controller?.owner?.username||'';
  const paths=homes.map(home=>distances(memory,home,username));
  const minerals=new Set(homes.map(n=>memory.intel[n]?.mineral));
  const industry=homes.some(n=>{
    const structures=Game.rooms[n].find(FIND_STRUCTURES);
    return Game.rooms[n].storage?.my && (memory.colonies[n]?.staffing?.haulCarry||0)>0 &&
      structures.some(s=>s.structureType===STRUCTURE_EXTRACTOR && s.my && s.isActive()) &&
      structures.some(s=>s.structureType===STRUCTURE_LAB && s.my && s.isActive());
  });
  const rooms=territory.rooms(memory.block).map(name=>{
    const info=memory.intel[name];
    const fresh=info && Game.time-info.lastSeen<=500;
    const distance=Math.min(...paths.map(p=>p.get(name)??Infinity));
    const status=homes.includes(name)?'owned':!fresh?'awaiting survey':info.npc||info.kind==='controllerless'?'resource':
      info.owner||(info.unsafeUntil||0)>Game.time?'contested':
      info.reservation && info.reservation!==username && (info.reservationUntil||0)>Game.time?'reserved':
      !info.claimSurvey||Game.time-info.claimSurvey.tick>500?'awaiting survey':!info.claimSurvey.site||!Number.isFinite(distance)?'inaccessible':'eligible';
    const site=info?.claimSurvey?.site;
    const neighbors=(info?.exits||[]).filter(n=>territory.contains(n,memory.block)).map(n=>memory.intel[n]);
    const energy=(info?.sources||[]).reduce((n,s)=>n+(s.slots.length?20+Math.min(5,s.slots.length):0),0)+(site?site.space/4-site.travel/5:0);
    const neighborhood=neighbors.reduce((n,i)=>n+(i&&i.kind==='controller'&&intel.safe(i,username)?2+(i.sources?.length||0):0),0);
    const defense=-(site?.perimeter||0)/3-(Number.isFinite(distance)?distance:10)*3-neighbors.filter(i=>i&&!intel.safe(i,username,false)).length*5-neighbors.length;
    const stocked=info?.mineral && homes.some(n=>(Game.rooms[n].storage?.store.getUsedCapacity(/** @type {ResourceConstant} */(info.mineral))||0)>=1000);
    const mineral=info?.mineral&&!stocked&&!minerals.has(info.mineral)?(industry?12:2)*(memory.mineralNeeds?.includes(info.mineral)?2:1):0;
    const displaced=homes.reduce((sum,home)=>sum+require('economy.growth').displaced(memory.colonies[home] || {},name),0);
    return {name,status,energy,neighborhood,defense,mineral,displaced,score:energy+neighborhood+defense+mineral-displaced*2};
  });
  rooms.sort((a,b)=>Number(b.status==='eligible')-Number(a.status==='eligible')||b.score-a.score||a.name.localeCompare(b.name));
  memory.claimRanking={tick:Game.time,rooms,resurvey:rooms.filter(r=>r.status==='awaiting survey').map(r=>r.name)};
}
module.exports={survey,distances,update};
