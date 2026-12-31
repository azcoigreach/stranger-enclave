'use strict';
const territory = require('territory.policy');

const limits=require('core.config').intervals;
// Only immutable terrain is cached. A room entry replaces all prior source IDs.
/** @type {Map<string, Map<string,{x:number,y:number}[]>>} */
const geometry = new Map();
/** @param {Room} room @param {Source} source */
function sourceTiles(room, source) {
  const pos=source.pos;
  const terrain = room.getTerrain(), tiles = [];
  for (let x = Math.max(1,pos.x-1); x <= Math.min(48,pos.x+1); x++) {
    for (let y = Math.max(1,pos.y-1); y <= Math.min(48,pos.y+1); y++) {
      if (x === pos.x && y === pos.y || terrain.get(x,y) & TERRAIN_MASK_WALL) continue;
      tiles.push({x,y});
    }
  }

  return tiles;
}

/** @param {Room} room @param {BotMemory} memory @param {IntelRecord|undefined} previous */
function geography(room,memory,previous){
  const sources=room.find(FIND_SOURCES).sort((a,b)=>a.id.localeCompare(b.id));
  const exits=Object.values(Game.map.describeExits(room.name)||{}).sort();
  let tiles=geometry.get(room.name);
  if(previous?.lastSeen===Game.time-1&&previous.surveyDue&&previous.surveyDue>Game.time&&
      previous.owner===room.controller?.owner?.username&&previous.exits?.join('/')===exits.join('/')&&
      previous.sources?.length===sources.length&&sources.every((s,i)=>{
        const old=previous.sources?.[i];
        return old?.id===s.id&&old.x===s.pos.x&&old.y===s.pos.y;
      })){
    // Rebuilding a disposable cache must not shift a persistent deadline.
    if(!tiles||sources.some(s=>!tiles?.has(s.id))){
      tiles=new Map(sources.map(s=>[s.id,sourceTiles(room,s)]));
      geometry.set(room.name,tiles);
    }
    return {sources,tiles,exits,mineral:previous.mineral,surveyAt:previous.surveyAt,surveyDue:previous.surveyDue};
  }
  tiles=new Map(sources.map(s=>[s.id,sourceTiles(room,s)]));
  geometry.set(room.name,tiles);
  const {x,y}=territory.coordinates(room.name);
  const offset=((x-memory.block.minX+1)*11+y-memory.block.minY+1)%limits.geographySpread;
  return {sources,tiles,exits,mineral:room.find(FIND_MINERALS)[0]?.mineralType,
    surveyAt:Game.time,surveyDue:Game.time+limits.geography+offset};
}

/** Persist only observed facts. Unknown rooms never acquire invented safety or sources.
 * @param {Room} room @param {BotMemory} memory
 */
function observe(room, memory) {
  if (!territory.operational(room.name, memory.block)) return;
  const controller = room.controller, structures = room.find(FIND_STRUCTURES);
  const hostiles = room.find(FIND_HOSTILE_CREEPS);
  /** @type {Record<string,number>} */
  const hostileParts = {};
  for (const creep of hostiles) for (const part of creep.body) if (part.hits > 0) hostileParts[part.type] = (hostileParts[part.type] || 0) + 1;
  const npc = structures.some(s => s.structureType === STRUCTURE_KEEPER_LAIR || s.structureType === STRUCTURE_INVADER_CORE);
  const previous = memory.intel[room.name];
  // A single pass replaces an entire structure scan for every source neighbor.
  const blocked = new Set();
  for (const s of structures) {
    if (s.structureType !== STRUCTURE_ROAD && s.structureType !== STRUCTURE_CONTAINER &&
        !(s.structureType === STRUCTURE_RAMPART && s.my)) blocked.add(s.pos.y*50+s.pos.x);
  }
  const node=structures.find(s=>String(s.structureType)==='terminalNode');
  const ruins=room.find(FIND_RUINS);
  const ruin=!node && typeof STRUCTURE_TERMINAL_NODE!=='undefined' &&
    ruins.find(r=>String(r.structure?.structureType)==='terminalNode');
  const {sources,tiles,exits,mineral,surveyAt,surveyDue}=geography(room,memory,previous);
  const vision=controller?.my?'owned':require('colony.snapshot').present(room.name).some(c=>c.memory.role==='scout')?'scout':
    memory.survey?.observations?.[room.name]?.tick===Game.time-1?'observer':'visible';
  memory.intel[room.name] = {
    vision,surveyAt,surveyDue,exits,mineral,
    terminalNode:node ? {x:node.pos.x,y:node.pos.y,hits:node.hits,active:node.isActive(),state:node.isActive()?'active':'regrowing'} :
      ruin ? {x:ruin.pos.x,y:ruin.pos.y,active:false,state:'ruin'} : undefined,
    lastSeen: Game.time, kind: controller ? (controller.my ? 'owned' : 'controller') : 'controllerless',
    owner: controller && controller.owner && controller.owner.username,
    reservation: controller && controller.reservation && controller.reservation.username,
    reservationUntil: controller && controller.reservation ? Game.time + controller.reservation.ticksToEnd : undefined,
    controller: controller ? {x:controller.pos.x, y:controller.pos.y} : undefined,
    claimSurvey:previous?.claimSurvey,
    hostileParts, npc,
    hostiles: hostiles.map(c => require('defense.threat').profile(c)).sort((a,b)=>a.id.localeCompare(b.id)),
    unsafeUntil: hostiles.some(require('defense.threat').armed) || npc ? Game.time + 1500 : (previous && previous.unsafeUntil || 0),
    sources: sources.map(source => {
      const slots = (tiles.get(source.id)||[]).filter(p => !blocked.has(p.y*50+p.x));
      return {id:source.id, x:source.pos.x, y:source.pos.y, capacity:source.energyCapacity, slots};
    }),
  };
  const info=memory.intel[room.name];
  if(!controller?.my&&structures.some(s=>s.structureType===STRUCTURE_TOWER&&!s.my&&(s.store?.energy??10)>=10&&s.isActive?.()!==false))
    info.scoutTower=true;
  if(previous?.scoutIncident&&Game.time-previous.scoutIncident.tick<require('core.config').intervals.scoutEvidence)
    info.scoutIncident=previous.scoutIncident;
  const armed=info.hostiles?.filter(require('defense.threat').armedProfile);
  if(!npc&&armed?.length&&armed.every(p=>p.kind==='player')&&
      (!(previous?.unsafeUntil&&previous.unsafeUntil>Game.time)||previous.scoutPlayerUntil===previous.unsafeUntil))
    info.scoutPlayerUntil=info.unsafeUntil;
  else if(!npc&&!armed?.length&&previous?.scoutPlayerUntil===info.unsafeUntil)
    info.scoutPlayerUntil=previous?.scoutPlayerUntil;
  require('territory.npc').observe(room,info,previous,memory.block,structures,ruins,blocked);
  // Transit vision supplies threat and exit evidence, never a work survey.
  if(!territory.contains(room.name,memory.block)){
    require('territory.highway').observe(room,info,structures);
    const walls=structures.filter(s=>s.structureType===STRUCTURE_WALL).map(s=>({x:s.pos.x,y:s.pos.y}));
    if(walls.length)info.wallAccess={home:memory.home||'',signature:'',tick:Game.time,walls,blocked:[]};
    return;
  }
  require('territory.access').observe(room,memory,info,structures,previous?.wallAccess);
  require('operations.keeper').observe(room,info,memory.block);
  if(controller && !controller.my && (!info.claimSurvey || Game.time-info.claimSurvey.tick>=require('core.config').intervals.claimSurvey) &&
    require('core.runtime').optionalWorkAllowed())
    info.claimSurvey={tick:Game.time,site:require('expansion.ranking').survey(room,info)};
  require('operations.campaign').observe(room,info);

}
/** @param {IntelRecord} intel @param {string} username */
function uncontested(intel, username) {
  return !intel.npcState?.roaming && !(intel.unsafeUntil && intel.unsafeUntil > Game.time) &&
    (!intel.owner || intel.owner === username) &&
    (!intel.reservation || intel.reservation === username || (intel.reservationUntil || 0) <= Game.time);
}
/** @param {IntelRecord | undefined} intel @param {string} username @param {boolean} fresh */
function safe(intel, username, fresh = true) {
  return Boolean(intel && (!fresh || Game.time - intel.lastSeen <= 500) && !intel.npc && uncontested(intel, username));
}
/** A scout may recheck a temporary core at its destination. The saved observation
 * stays unsafe for transit and mining until someone sees the room again.
 * @param {IntelRecord | undefined} intel @param {string} username */
function scoutDestination(intel, username) {
  if (!intel) return true;
  if (!uncontested(intel, username)||intel.scoutTower) return false;
  if (!intel.npc) return true;
  return intel.kind === 'controller' && !intel.owner && Game.time - intel.lastSeen > 500 &&
    (!intel.npcState||intel.npcState.phase==='lesser') && intel.outpost?.kind === 'stronghold' && intel.outpost.lairs.length === 0;
}
/** Game-owned objects reflect the current player even after the original colony is lost. */
function username() {
  for (const room of Object.values(Game.rooms))
    if (room.controller?.my && room.controller.owner) return room.controller.owner.username;
  return Object.values(Game.spawns).find(s=>s.my && s.owner)?.owner.username ||
    Object.values(Game.creeps).find(c=>c.my && c.owner)?.owner.username || '';
}
// Growth and mine restoration still use the uncontested predicate above.
/** @param {IntelRecord|undefined} info @param {string} user */
function probe(info,user){
  return !info||require('operations.risk').allowed(info,true)||!!info.npc&&scoutDestination(info,user);
}
module.exports = { username, observe, safe, scoutDestination, probe };
