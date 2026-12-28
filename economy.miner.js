'use strict';
const movement = require('movement.local');
const mining = require('economy.mining');

/** Stationary drop miner: WORK stays on its assigned source; transport is separate.
 * No CARRY is required: harvested energy falls on the miner's tile. Never hauls.
 * @param {Creep} creep @param {ColonySnapshot} colony @param {BlockBounds} block
 * @param {WorkerTurn} [work]
 */
function run(creep, colony, block, work = {}) {
  if (creep.spawning) return;
  const assignment = mining.assign(colony).get(creep.name);
  if (!assignment) {
    creep.memory.task = 'WAIT_MINING_SLOT';
    const waitingSource = colony.sources.find(s => s.id === creep.memory.sourceId);
    if (!waitingSource) return;
    if (!creep.pos.inRangeTo(waitingSource, 2)) movement.move(creep, waitingSource.pos, 2, block);
    else {
      // Range two of the source can be three slow steps from the only station.
      // Close the gap just before handoff, leaving a second face for collection.
      const incumbent = colony.workers.find(c => c.memory.role === 'miner' && c.memory.sourceId === waitingSource.id &&
        c.memory.miningSpot && c.pos.getRangeTo(c.memory.miningSpot.x,c.memory.miningSpot.y) === 0 &&
        c.ticksToLive !== undefined && c.ticksToLive <= 20);
      if (!incumbent || creep.pos.inRangeTo(incumbent,1)) return;
      const terrain = colony.room.getTerrain();
      const blocked = [...colony.structures,...colony.sites,...colony.sources,colony.controller,
        ...colony.room.find(FIND_MINERALS),...colony.room.find(FIND_CREEPS),
        ...colony.room.find(FIND_POWER_CREEPS),...colony.workers];
      const access = require('planning.grid').neighbors(incumbent.pos.y*50+incumbent.pos.x)
        .filter(i=>{
          const x=i%50, y=Math.floor(i/50);
          return x>0 && y>0 && x<49 && y<49 && !(terrain.get(x,y)&TERRAIN_MASK_WALL) &&
            !blocked.some(o=>o.pos.getRangeTo(x,y)===0);
        });
      if (access.length>=2) movement.move(creep,incumbent.pos,1,block);
    }
    return;
  }
  const { source, pos } = assignment;
  creep.memory.task = source.energy ? 'MINE' : 'WAIT_SOURCE_REGEN';
  if (creep.pos.getRangeTo(pos.x, pos.y) !== 0) {
    const target = colony.room.getPositionAt(pos.x, pos.y);
    if (target) require('economy.cargo').station(work,creep,source,pos,movement.move(creep,target,0,block));
    return;
  }
  work.assignments?.end(creep.name,'COMPLETE');
  if (source.energy > 0) creep.memory.lastAction = creep.harvest(source);
}
module.exports = { run };
