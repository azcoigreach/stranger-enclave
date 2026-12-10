'use strict';
const grid = require('planning.grid');
const construction = require('economy.construction');
const layout = require('planning.layout');
const perimeter = require('planning.perimeter');
const links = require('planning.links');
const mature = require('planning.mature');

/** Incremental bootstrap extension/tower placement, not the full mature planner.
 * Stores cursor/status plus the established layout in the colony record. At most 12 candidates and one site
 * per scheduled run. Preserves reachable tiles around all critical objects/exits.
 */

/** @param {{x:number,y:number}} pos */
const cell = pos => pos.y * 50 + pos.x;

/** Capture the routes available before adding an obstacle. A sealed exit or an
 * isolated wall can already be unreachable when a colony starts building.
 * @param {ColonySnapshot} colony */
function placementAccess(colony) {
  const terrain = colony.room.getTerrain();
  const walk = Array.from({length: 2500}, (_, i) => !(terrain.get(i % 50, Math.floor(i / 50)) & TERRAIN_MASK_WALL));
  const existing = [...colony.structures, ...colony.sites];
  for (const item of existing) {
    if (item.structureType !== STRUCTURE_ROAD && item.structureType !== STRUCTURE_CONTAINER &&
        !(item.structureType === STRUCTURE_RAMPART && 'my' in item && item.my)) walk[cell(item.pos)] = false;
  }
  for (const item of [...colony.sources, colony.controller, ...colony.room.find(FIND_MINERALS)]) walk[cell(item.pos)] = false;

  const spawnNeighbors = grid.neighbors(cell(colony.spawns[0].pos));
  const start = spawnNeighbors.find(i => walk[i]);
  const before = grid.flood(walk, start === undefined ? [] : [start]);
  const exits = colony.room.find(FIND_EXIT).map(cell).filter(i => before.has(i));
  const targets = existing.map(s => grid.neighbors(cell(s.pos))).filter(tiles => tiles.some(i => before.has(i)));
  for (const obj of [...colony.sources, colony.controller, ...colony.spawns]) targets.push(grid.neighbors(cell(obj.pos)));

  return (/** @type {number} */ x, /** @type {number} */ y) => {
    const candidate = y * 50 + x;
    const origin = spawnNeighbors.find(i => before.has(i) && i !== candidate);
    if (origin === undefined || !before.has(candidate)) return false;
    const after = grid.flood(walk, [origin], new Set([candidate]));
    return grid.neighbors(candidate).some(i => after.has(i)) && exits.every(i => after.has(i)) &&
      targets.every(tiles => tiles.some(i => after.has(i)));
  };
}

/** @param {ColonySnapshot} colony @param {number} x @param {number} y */
function preservesAccess(colony, x, y) {
  return placementAccess(colony)(x, y);
}

/** @param {ColonySnapshot} colony @param {ColonyRecord} record @param {() => boolean} allowed */
function run(colony, record, allowed) {
  layout.observe(colony, record);
  if (colony.hostiles.length) { record.planning = 'HOSTILES_PRESENT'; return; }

  if (colony.sites.length >= 3 || Object.keys(Game.constructionSites).length >= MAX_CONSTRUCTION_SITES) {
    record.planning = 'CONSTRUCTION_BACKLOG'; return;
  }
  if (layout.rebuild(colony, record, allowed)) return;
  if (!colony.spawns.length) { record.planning = 'NO_ANCHOR_SPAWN'; return; }
  const existing = [...colony.structures, ...colony.sites];
  const type = construction.structureOrder(colony).find(t => t !== STRUCTURE_SPAWN &&
    existing.filter(s => s.structureType === t).length < (CONTROLLER_STRUCTURES[t][colony.controller.level] || 0));
  if (!type) {
    if(links.run(colony,record,preservesAccess,allowed)) return;
    if(perimeter.build(colony,record,allowed)) return;
    record.planning = record.perimeter && record.perimeter.status !== 'ENCLOSED' ? `PERIMETER_${record.perimeter.status}` : 'BOOTSTRAP_PHASE_COMPLETE'; return;
  }
  if(record.perimeterProposal) {record.planning='WAIT_VALIDATED_PERIMETER';return;}
  if(record.perimeter?.version===2) {
    if(record.mature?.status!=='RESERVED' || record.mature.policyKey!==mature.policyKey()){record.planning='WAIT_VALIDATED_CAPACITY';return;}
    const target=record.mature.buildings.find(b=>b.type===type && !existing.some(s=>s.structureType===type && s.pos.x===b.x && s.pos.y===b.y));
    if(!target || !mature.safePosition(target,record.perimeter)){record.planning='NO_SAFE_RESERVED_POSITION';return;}
    const result=colony.room.createConstructionSite(target.x,target.y,type);
    if(result===OK)layout.rememberSite(record,target);
    record.planning=result===OK ? `PLACED_RESERVED_${type}` : `RESERVED_SITE_FAILED_${result}`;return;
  }
  const anchor = colony.spawns[0].pos;
  const terrain = colony.room.getTerrain();
  // A resume point is valid only for the same anchor and occupied tiles. Old
  // records lack this key and start a fresh nearest-first search once.
  const occupancy = existing.map(s => cell(s.pos) + '/' + s.structureType +
    (s.structureType === STRUCTURE_RAMPART && 'my' in s && s.my ? '/owned' : '')).sort();
  const searchKey = [cell(anchor), ...occupancy].join('|');
  if (record.plannerSearchKey !== searchKey) {
    record.plannerCursor = 0;
    record.plannerSearchKey = searchKey;
  }
  // Parity spacing leaves walkways; ordered by distance without assuming a fixed footprint.
  const candidates = [];
  for (let x = 3; x <= 46; x++) for (let y = 3; y <= 46; y++) {
    if ((x + y) % 2 === (anchor.x + anchor.y) % 2) candidates.push({ x, y });
  }
  candidates.sort((a, b) => Math.max(Math.abs(a.x - anchor.x), Math.abs(a.y - anchor.y)) -
    Math.max(Math.abs(b.x - anchor.x), Math.abs(b.y - anchor.y)) || a.x - b.x || a.y - b.y);
  /** @type {ReturnType<typeof placementAccess> | undefined} */
  let accessible;
  for (let attempt = 0; attempt < 12 && allowed(); attempt++) {
    const index = (record.plannerCursor || 0) % candidates.length;
    record.plannerCursor = index + 1;
    const { x, y } = candidates[index];
    if (terrain.get(x, y) & TERRAIN_MASK_WALL) continue;
    if(!mature.safePosition({x,y},record.perimeter)) continue;
    if (existing.some(s => s.pos.x === x && s.pos.y === y)) continue;
    if ([...colony.sources, colony.controller, ...colony.room.find(FIND_MINERALS), ...colony.spawns].some(s =>
      Math.max(Math.abs(s.pos.x - x), Math.abs(s.pos.y - y)) <= 2)) continue;
    accessible ??= placementAccess(colony);
    if (!accessible(x, y)) continue;
    const result = colony.room.createConstructionSite(x, y, type);
    if (result === OK) layout.rememberSite(record, { type, x, y });
    record.planning = result === OK ? `PLACED_${type}_${x}_${y}` : `SITE_FAILED_${result}`;
    return;
  }
  record.planning = 'SEARCHING_FOR_ACCESSIBLE_PLACEMENT';
}

module.exports = { run, preservesAccess };
