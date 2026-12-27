'use strict';
const grid=require('planning.grid');
const territory=require('territory.policy');
const runtime=require('core.runtime');
const passage=require('operations.passage');
const cell=(/** @type {{x:number,y:number}} */ p)=>p.y*50+p.x;

/** Compare paths from the sponsor-facing entrance with and without removable walls.
 * Persist only destinations whose access changes; natural isolation is not a dismantling order.
 * @param {Room} room @param {BotMemory} memory @param {IntelRecord} info
 * @param {AnyStructure[]} structures @param {IntelRecord['wallAccess']} previous */
function observe(room,memory,info,structures,previous) {
  if (room.controller?.owner || room.controller?.my || info.npc) return;
  const walls=structures.filter(s=>s.structureType===STRUCTURE_WALL);
  if (!walls.length) return;
  const exits=Game.map.describeExits(room.name)||{};
  const homes=Object.keys(memory.colonies).filter(name=>Game.rooms[name]?.controller?.my && Game.rooms[name]?.storage?.my).sort();
  if (!homes.length && memory.home && Game.rooms[memory.home]?.controller?.my) homes.push(memory.home);
  const home=homes.find(name=>Object.values(exits).includes(name)) || homes[0];
  if (!home) return;
  const signature=walls.map(w=>w.id).sort().join('/');
  if (previous?.signature===signature && previous.home===home) {
    info.wallAccess=previous;
    if (previous.tick>=0 && Game.time-previous.tick<require('core.config').intervals.wallSurvey) return;
  }
  info.wallAccess ||= {home,signature,tick:-1,walls:walls.map(w=>({x:w.pos.x,y:w.pos.y})),blocked:[]};
  if (!runtime.optionalWorkAllowed()) return;
  const route=Game.map.findRoute(room.name,home,{routeCallback:name=>require('territory.routes').transit(name,memory)?1:Infinity});
  const entry=Object.entries(exits).find(([,name])=>name===home)?.[0] || (Array.isArray(route)&&route[0]?.exit);
  if (!entry) return;
  const terrain=room.getTerrain(),walk=Array.from({length:2500},(_,i)=>!(terrain.get(i%50,Math.floor(i/50))&TERRAIN_MASK_WALL));
  const closed=new Set();
  for (const s of structures) {
    if (s.structureType===STRUCTURE_WALL && passage.removable(s,room,memory)) closed.add(cell(s.pos));
    else if (OBSTACLE_OBJECT_TYPES.some(t=>t===s.structureType) || s.structureType===STRUCTURE_RAMPART && !s.my && !s.isPublic) walk[cell(s.pos)]=false;
  }
  for (const obj of [room.controller,...room.find(FIND_SOURCES),...room.find(FIND_MINERALS)]) if (obj) walk[cell(obj.pos)]=false;
  const border=room.find(FIND_EXIT);
  const side=(/** @type {number} */ dir)=>border.filter(p=>dir===1?p.y===0:dir===3?p.x===49:dir===5?p.y===49:p.x===0).map(cell);
  const starts=side(Number(entry));
  const reachable=grid.flood(walk,starts,closed),open=grid.flood(walk,starts);
  /** @type {PassageGoal[]} */ const blocked=[];
  const controller=room.controller?.pos, adjacent=controller ? grid.neighbors(cell(controller)) : [];
  if (controller && !adjacent.some(i=>reachable.has(i)) && adjacent.some(i=>open.has(i))) {
    blocked.push({home,room:room.name,x:controller.x,y:controller.y,range:1,kind:'access',id:'controller/'+room.name});
  }
  for (const [dir,next] of Object.entries(exits)) {
    if (!territory.contains(next,memory.block)) continue;
    const tiles=side(Number(dir));
    if (tiles.some(i=>reachable.has(i))) continue;
    const goal=tiles.find(i=>open.has(i));
    if (goal!==undefined) blocked.push({home,room:room.name,x:goal%50,y:Math.floor(goal/50),range:0,kind:'access',id:'exit/'+room.name+'/'+next});
  }
  const plan=previous?.signature===signature && previous.home===home ? previous.plan : undefined;
  info.wallAccess={home,signature,tick:Game.time,walls:walls.map(w=>({x:w.pos.x,y:w.pos.y})),blocked};
  if(plan && blocked.some(g=>g.id===plan.goal))info.wallAccess.plan=plan;
}
module.exports={observe};
