'use strict';
const cpu=require('core.cpu');

/** Geometry caches contain plain positions only. Assignments live on the tick snapshot. */
/** @type {Map<string, {tick:number, key:string, slots:Map<string, Array<{x:number,y:number}>>}>} */
const cache = new Map();
/** @param {{x:number,y:number}} p */
const tile = p => `${p.x},${p.y}`;

/** Count usable source-adjacent tiles, including access from colony infrastructure.
 * Static blockers affect capacity; creeps affect this tick's assignments only.
 * @param {ColonySnapshot} colony @returns {Map<string, Array<{x:number,y:number}>>}
 */
function slots(colony) {
  if(colony.miningSlots)return colony.miningSlots;
  const structures = [...colony.structures, ...colony.sites];
  // Surviving harvesters remain valid access origins while rebuilding the last spawn.
  const origins = colony.spawns.length ? colony.spawns.map(s => s.pos) :
    colony.workers.filter(c => !c.spawning && c.getActiveBodyparts(WORK) > 0).map(c => c.pos);
  const key = [...structures.map(s => `${s.id}:${s.structureType}:${tile(s.pos)}:${'my' in s && s.my}`),
    ...colony.sources.map(s => `${s.id}:${tile(s.pos)}`), ...origins.map(p => tile(p))].sort().join('|');
  const saved = cache.get(colony.room.name);
  if (saved && saved.key === key && Game.time - saved.tick < require('core.config').intervals.miningGeometry) {
    if(require('colony.snapshot').active())colony.miningSlots=saved.slots;
    cpu.hit('reach','mining.geometry',undefined,colony.room.name);
    return saved.slots;
  }
  const blocked = new Set(structures.filter(s => s.structureType !== STRUCTURE_ROAD && s.structureType !== STRUCTURE_CONTAINER &&
    !(s.structureType === STRUCTURE_RAMPART && 'my' in s && s.my)).map(s => tile(s.pos)));
  for (const object of [...colony.sources, colony.controller, ...colony.room.find(FIND_MINERALS)]) blocked.add(tile(object.pos));
  const terrain = colony.room.getTerrain(), result = new Map();
  for (const source of colony.sources) {
    const positions = [];
    for (let x = source.pos.x - 1; x <= source.pos.x + 1; x++) for (let y = source.pos.y - 1; y <= source.pos.y + 1; y++) {
      if (x <= 0 || y <= 0 || x >= 49 || y >= 49 || blocked.has(`${x},${y}`) || (terrain.get(x, y) & TERRAIN_MASK_WALL)) continue;
      const reachable = origins.some(origin => {
        const path = cpu.probe('reach','mining.geometry',
          ()=>origin.findPathTo(x, y, { range: 0, maxRooms: 1, ignoreCreeps: true, maxOps: 3000 }),
          ()=>[cpu.point(origin),x,y].join('/'),undefined,
          steps=>origin.getRangeTo(x,y)!==0 && (steps[steps.length-1]?.x!==x || steps[steps.length-1]?.y!==y),colony.room.name);
        const end = path[path.length - 1];
        return origin.getRangeTo(x, y) === 0 || Boolean(end && end.x === x && end.y === y);
      });
      if (reachable) positions.push({ x, y });
    }
    result.set(source.id, positions);
  }
  if (cache.size >= 81) cache.clear();
  cache.set(colony.room.name, { tick: Game.time, key, slots: result });
  if(require('colony.snapshot').active())colony.miningSlots=result;
  return result;
}

/** Reserve exact harvesting tiles for active miners and bootstrap gatherers.
 * Active miners win, with incumbents before saved claims and newcomers. Replacements keep
 * their source when all productive slots are full, so spawning counts them once.
 * @param {ColonySnapshot} colony @returns {Map<string, MiningAssignment>}
 */
function assign(colony) {
  if (colony.mining) return colony.mining;
  const geometry = slots(colony), assignments = new Map(), taken = new Set(), load = new Map();
  /** @type {Map<string,string>} */
  const occupied = new Map(colony.room.find(FIND_CREEPS).map(c => [tile(c.pos), c.id]));
  /** @type {Set<string>} */
  const mobile = new Set(colony.workers.filter(c => !c.spawning && !c.memory.evacuation &&
    c.getActiveBodyparts(MOVE) && c.memory.role !== 'miner').map(c=>c.id));
  for (const creep of colony.workers.filter(c => !c.spawning)) occupied.set(tile(creep.pos), creep.id);
  for (const creep of colony.room.find(FIND_POWER_CREEPS)) occupied.set(tile(creep.pos), creep.id);
  const fed = colony.workers.some(c => !c.spawning && c.memory.role === 'miner') &&
    colony.workers.some(c => !c.spawning && c.memory.role === 'hauler');
  const harvesters = colony.workers.filter(c => !c.memory.evacuation && c.getActiveBodyparts(WORK) > 0 &&
    (c.memory.role === 'miner' || (!fed && !c.spawning && c.memory.role === 'bootstrap' &&
      c.store.getFreeCapacity(RESOURCE_ENERGY) > 0 && (!c.memory.working || c.store.getUsedCapacity(RESOURCE_ENERGY) === 0))));
  const rank = (/** @type {Creep} */ creep) => {
    const positions = geometry.get(creep.memory.sourceId || '') || [];
    return !creep.spawning && positions.some(p => tile(p) === tile(creep.pos)) ? 0 : creep.memory.miningSpot ? 1 : 2;
  };
  harvesters.sort((a, b) => Number(a.spawning) - Number(b.spawning) ||
    Number(b.memory.role === 'miner') - Number(a.memory.role === 'miner') || rank(a) - rank(b) || a.name.localeCompare(b.name));
  for (const creep of harvesters) {
    const sources = colony.sources.filter(s => creep.memory.role === 'miner' || s.energy > 0).slice();
    sources.sort((a, b) => Number(b.id === creep.memory.sourceId) - Number(a.id === creep.memory.sourceId) ||
      (load.get(a.id) || 0) - (load.get(b.id) || 0) || creep.pos.getRangeTo(a) - creep.pos.getRangeTo(b) || a.id.localeCompare(b.id));
    for (const source of sources) {
      // Reassign excess dedicated miners only where additional harvesting is useful.
      if (creep.memory.role === 'miner' && source.id !== creep.memory.sourceId &&
          harvesters.filter(other => other !== creep && other.memory.role === 'miner' && other.memory.sourceId === source.id)
            .reduce((sum, other) => sum + other.getActiveBodyparts(WORK), 0) >= Math.ceil(source.energyCapacity / ENERGY_REGEN_TIME / HARVEST_POWER)) continue;
      const positions = (geometry.get(source.id) || []).slice().sort((a, b) =>
        Number(tile(b) === tile(creep.pos)) - Number(tile(a) === tile(creep.pos)) ||
        Number(source.id === creep.memory.sourceId && tile(b) === tile(creep.memory.miningSpot || { x: -1, y: -1 })) -
        Number(source.id === creep.memory.sourceId && tile(a) === tile(creep.memory.miningSpot || { x: -1, y: -1 })) ||
        Number(occupied.has(tile(a))) - Number(occupied.has(tile(b))) ||
        creep.pos.getRangeTo(a.x, a.y) - creep.pos.getRangeTo(b.x, b.y) || a.x - b.x || a.y - b.y);
      for (const pos of positions) {
        const occupant = occupied.get(tile(pos));
        if (taken.has(tile(pos)) || (occupant && occupant !== creep.id && !mobile.has(occupant))) continue;
        let next;
        if (!creep.spawning && creep.pos.getRangeTo(pos.x, pos.y) !== 0) {
          const path = cpu.probe('reach','mining.assign',()=>creep.pos.findPathTo(pos.x, pos.y, { range: 0, maxRooms: 1, ignoreCreeps: true, maxOps: 1500,
            costCallback(roomName, matrix) {
              for (const other of harvesters) {
                if (other !== creep && rank(other) === 0 && (other.memory.role === 'miner' || creep.memory.role !== 'miner')) matrix.set(other.pos.x, other.pos.y, 255);
              }
              return matrix;
            },
          }),()=>[cpu.point(creep.pos),pos.x,pos.y].join('/'),creep,
          steps=>steps[steps.length-1]?.x!==pos.x || steps[steps.length-1]?.y!==pos.y);
          next = path[0];
          const end = path[path.length - 1];
          if (!end || end.x !== pos.x || end.y !== pos.y) continue;
        }
        assignments.set(creep.name, { source, pos, next }); taken.add(tile(pos));
        load.set(source.id, (load.get(source.id) || 0) + creep.getActiveBodyparts(WORK));
        creep.memory.sourceId = source.id; creep.memory.miningSpot = { ...pos };
        break;
      }
      if (assignments.has(creep.name)) break;
    }
    if (!assignments.has(creep.name)) delete creep.memory.miningSpot;
  }
  colony.mining = assignments;
  return assignments;
}

/** After defense and before controller traffic or individual roles. Keep coordinated
 * moves separate from planning (which also runs during spawn arbitration).
 * @param {ColonySnapshot} colony @param {ColonyRecord} [record]
 * @param {WorkerTurn['assignments']} [jobs] */
function prepare(colony,record,jobs) {
  if (colony.miningPrepared) return;
  colony.miningPrepared=true;
  const traffic=require('movement.yield'), assignments=assign(colony);
  const workers=new Map(colony.workers.map(c=>[c.name,c]));
  const protectedJobs=new Set();
  for (const [name,{pos}] of assignments) {
    const owner=workers.get(name), target=colony.room.getPositionAt(pos.x,pos.y);
    if (owner && target && traffic.reserve(target,owner)) protectedJobs.add(name);
  }
  const actions=new Map();
  for (const [name,{next,pos}] of assignments) {
    const owner=workers.get(name);
    if (!owner || !protectedJobs.has(name) || !next || owner.spawning || owner.pos.getRangeTo(next.x,next.y)!==1) continue;
    // Ordinary traffic owns distant movement. Reserve the final approach or
    // intervene when a stationary carrier has already stalled a traveling miner.
    const approaching=tile(next)!==tile(pos);
    if (approaching && (owner.memory.role!=='miner' ||
        (owner.pos.getRangeTo(pos.x,pos.y)>3 && !owner.memory.motion?.stuck))) continue;
    const step=colony.room.getPositionAt(next.x,next.y);
    if (!step || (approaching && !traffic.reserve(step,owner))) continue;
    const blocker=colony.workers.find(c=>!c.spawning && c.pos.inRangeTo(step,0));
    if (!blocker || blocker.memory.role==='miner' || colony.hostiles.length ||
        (approaching && (blocker.memory.role!=='hauler' || (blocker.store.energy && !owner.memory.motion?.stuck)))) continue;
    const retry=owner.memory.task==='CLAIM_MINING_SLOT' && blocker.memory.task==='YIELD_MINING_SLOT';
    actions.set(name,traffic.swap(owner,blocker,colony,retry));
    // A held carrier cannot deliver or collect this tick. Release its
    // pending trip before peers dispatch, regardless of roster order.
    if(traffic.held(blocker))jobs?.interrupt(blocker.name);
  }
  if (!record) return;
  report(colony,record,actions);
}

/** One current snapshot per source. Never infer harvested energy from an accepted intent.
 * @param {ColonySnapshot} colony @param {ColonyRecord} record @param {Map<string,string>} actions */
function report(colony,record,actions) {
  const geometry=slots(colony), previous=record.miningSources, assignments=assign(colony);
  const occupants=new Map([...colony.room.find(FIND_CREEPS),...colony.room.find(FIND_POWER_CREEPS),
    ...colony.workers].map(c=>[tile(c.pos),c]));
  const events=colony.room.getEventLog();
  record.miningSources=Object.fromEntries(colony.sources.map(source=>{
    const positions=geometry.get(source.id) || [];
    const old=previous?.[source.id];
    const jobs=[...assignments].filter(([,a])=>a.source===source);
    const stations=jobs.map(([name,{pos}])=>{
      const occupant=occupants.get(tile(pos)), c=Game.creeps[name];
      const blocked=!!occupant && occupant!==c && !c?.spawning;
      const last=old?.stations?.find(s=>s.name===name && s.x===pos.x && s.y===pos.y);
      const harvested=events.some(e=>e.event===EVENT_HARVEST && e.objectId===c?.id && e.data.targetId===source.id);
      return {name,...pos,occupant:occupant?.name || occupant?.id,
        blocked:blocked ? (old?.tick===Game.time-1 ? last?.blocked || 0 : 0)+1 : 0,
        action:actions.get(name) || (c?.spawning ? 'SPAWNING' : blocked ? 'OCCUPIED' :
          occupant!==c ? 'APPROACH' : !source.energy ? 'REGEN' : harvested ? 'HARVESTED' : 'ON_TILE')};
    });
    const miners=colony.workers.filter(c=>c.memory.role==='miner' && c.memory.sourceId===source.id);
    const haul=colony.workers.filter(c=>!c.spawning && c.memory.role==='hauler' && c.memory.sourceId===source.id);
    const adjacent=stations.some(s=>s.blocked && Game.creeps[s.name]?.pos.getRangeTo(s.x,s.y)===1);
    const unavailable=!stations.length && positions.length>0 && positions.every(p=>occupants.has(tile(p)));
    const pickup=colony.room.find(FIND_DROPPED_RESOURCES).some(d=>d.resourceType===RESOURCE_ENERGY && d.pos.inRangeTo(source,2)) ||
      colony.structures.some(s=>s.structureType===STRUCTURE_CONTAINER && s.pos.inRangeTo(source,2) && s.store.energy>0);
    const work=miners.reduce((sum,c)=>sum+(c.spawning ? 0 : c.getActiveBodyparts(WORK)),0);
    const state=!positions.length ? 'INACCESSIBLE' : !source.energy ? 'REGEN' :
      unavailable || stations.some(s=>s.blocked) ? 'OCCUPIED' :
      !miners.length ? 'NO_MINER' : !work ? 'REPLACING' : !haul.length ? 'NO_HAULER' :
      work*HARVEST_POWER*ENERGY_REGEN_TIME<source.energyCapacity ? 'LOW_WORK' : 'STAFFED';
    return [source.id,{tick:Game.time,slots:positions.length,assigned:jobs.length,stations,
      waiting:miners.filter(c=>!assignments.has(c.name)).length,
      positions,state,work,pickup,
      haulers:haul.length,blockedTicks:(old?.blockedTicks || 0)+Number(adjacent && source.energy>0),
      harvested:record.economy?.bySource[source.id] || 0}];
  }));
}
module.exports = { slots, assign, prepare };
