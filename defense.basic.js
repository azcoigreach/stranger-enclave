'use strict';
const config=require('core.config');

/** @param {ColonySnapshot} colony */
function repairTarget(colony){
  return colony.structures.filter(s=>s.structureType===STRUCTURE_RAMPART && s.my && s.hits<config.defenseEmergencyHits)
    .sort((a,b)=>a.hits-b.hits || a.id.localeCompare(b.id))[0];
}

/** Coordinated tower fire; mobile defense shares target ordering.
 * Uses no persistent state; caller isolates errors. Never targets outside the room.
 * @param {ColonySnapshot} colony
 */
function run(colony) {
  const target = require('defense.threat').targets(colony.hostiles,colony.room)[0];
  const critical=repairTarget(colony);
  const state=Memory.enclave?.defense;
  const focus=state?.tick===Game.time?state.rooms[colony.room.name]?.focus:undefined;
  const profile=target&&focus?.id===target.id?require('defense.threat').profile(target):undefined;
  let raw=0;
  for (const structure of colony.structures) {
    if (structure.structureType === STRUCTURE_TOWER && structure.my && structure.isActive?.()!==false &&
        structure.store.getUsedCapacity(RESOURCE_ENERGY) >= TOWER_ENERGY_COST) {
      if(target){
        if(structure.attack(target)!==OK)continue;
        if(state?.tick===Game.time)require('defense.coverage').fired(state.rooms[colony.room.name],structure,target);
        if(profile&&focus){
          raw+=focus.towers.find(t=>t.id===structure.id)?.damage||0;
          if(require('defense.focus').afterVolley(profile,profile.hits,raw,focus.heal)<=0)break;
        }
      }
      else if(critical && structure.store.getUsedCapacity(RESOURCE_ENERGY)>=500) structure.repair(critical);
    }
  }
}

module.exports = { run, repairTarget };
