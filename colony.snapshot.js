'use strict';

/** Physical room membership is stable during a tick. Roles and assignments can change.
 * @type {Map<string,Creep[]>} */
const local = new Map();
let tick = -1;
/** @type {Map<string,ColonySnapshot>} */
const facts = new Map();
function begin() {
  homes.clear();
  local.clear();
  facts.clear();
  const actors = Object.values(Game.creeps);
  for (const creep of actors) {
    const name = creep.room.name;
    let roster = local.get(name);
    if (!roster) local.set(name, roster = []);
    roster.push(creep);
  }
  tick = Game.time;
  return actors;
}
/** @param {string} name */
function present(name) {
  return tick === Game.time ? local.get(name) || [] : Object.values(Game.creeps).filter(c => c.room.name === name);
}

/** Tick-local room facts. Never persist game objects. Missing vision is handled by the caller.
 * @param {Room} room @returns {ColonySnapshot}
 */
function create(room) {
  if (!room.controller || !room.controller.my) throw new Error('Colony is not owned');
  const saved = tick === Game.time && facts.get(room.name);
  const base = saved || {
    room, controller: room.controller,
    spawns: Object.values(Game.spawns).filter(s => s.room.name === room.name).sort((a, b) => a.name.localeCompare(b.name)),
    structures: room.find(FIND_STRUCTURES), sources: room.find(FIND_SOURCES),
    sites: room.find(FIND_MY_CONSTRUCTION_SITES), hostiles: room.find(FIND_HOSTILE_CREEPS),
    workers: [],
  };
  if (!saved && tick === Game.time) facts.set(room.name, base);
  return {
    ...base,
    workers: present(room.name).filter(c => ['bootstrap', 'miner', 'hauler', 'distributor', 'engineer'].includes(c.memory.role || '') &&
      c.memory.home === room.name && c.room.name === room.name).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// Only use inside the current game loop. Recheck changed worker roles on creation.
function active() { return tick === Game.time; }
/** Support actors may change homes before spawning. Rebuild again
 * after spawning so later reconciliation sees newly accepted bodies.
 * @type {Map<string,Creep[]>} */
const homes=new Map();
/** @param {Creep[]} actors */
function indexHomes(actors){
  homes.clear();
  for(const c of actors){
    const home=c.memory.home;
    if(!home)continue;
    const group=homes.get(home);
    if(group)group.push(c);
    else homes.set(home,[c]);
  }
}
/** @param {string} name */
function assigned(name){
  return active() && homes.size ? homes.get(name)||[] : Object.values(Game.creeps).filter(c=>c.memory.home===name);
}
module.exports = { indexHomes, assigned, begin, present, create, active };
