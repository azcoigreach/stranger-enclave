'use strict';
const config=require('core.config').defense;
const movement=require('defense.movement');

/** Take a bounded number of carrier turns, never change roles. Reserve cargo
 * while moving, but only credit OK transfers to the next volley.
 * @param {ColonySnapshot} colony @param {BotMemory} memory
 * @param {Map<string,number>} deliveries @param {Set<string>} handled */
function run(colony,memory,deliveries,handled){
  const room=colony.room;
  const towers=colony.structures.filter(/** @returns {s is StructureTower} */ s=>
    s.structureType===STRUCTURE_TOWER&&s.my&&s.isActive?.()!==false&&
    s.store.energy<config.emergencyShots*TOWER_ENERGY_COST).sort((a,b)=>a.store.energy-b.store.energy||a.id.localeCompare(b.id));
  if(!towers.length)return;
  const bank=[room.storage,room.terminal].find(b=>b?.my&&b.isActive?.()!==false&&b.store.energy>0);
  const carriers=colony.workers.filter(c=>['hauler','distributor'].includes(c.memory.role||'')&&
    require('economy.demand').canCarry(c)&&!c.fatigue&&!c.memory.passageReturn);
  const inDanger=(/** @type {Creep} */ c)=>colony.hostiles.some(h=>require('defense.threat').armed(h)&&
    c.pos.inRangeTo(h,h.getActiveBodyparts(RANGED_ATTACK)?3:1));
  const recovery=room.energyAvailable<SPAWN_ENERGY_CAPACITY&&colony.spawns.some(s=>!s.spawning);
  for(const t of towers.slice(0,recovery?1:config.reliefCarriers)){
    if(recovery&&t.store.energy>=config.recoveryShots*TOWER_ENERGY_COST)break;
    const options=carriers.filter(c=>!handled.has(c.name)&&!inDanger(c)&&(c.store.energy||bank));
    const distance=(/** @type {Creep} */ c)=>!c.store.energy&&bank?
      c.pos.getRangeTo(bank)+bank.pos.getRangeTo(t)+1:c.pos.getRangeTo(t);
    options.sort((a,b)=>distance(a)-distance(b)||a.name.localeCompare(b.name));
    for(const c of options.slice(0,config.reliefCarriers)){
      const source=c.store.energy?t:bank;
      if(!source)continue;
      const key=source===t?t.id:'pickup:'+source.id;
      const reserved=deliveries.get(key)||0;
      const amount=source===t?Math.min(c.store.energy,t.store.getFreeCapacity(RESOURCE_ENERGY)-reserved):
        Math.min(c.store.getFreeCapacity(RESOURCE_ENERGY),source.store.energy-reserved);
      if(amount<=0)continue;
      const adjacent=c.pos.inRangeTo(source,1);
      const result=adjacent?(source===t?c.transfer(t,RESOURCE_ENERGY,amount):c.withdraw(source,RESOURCE_ENERGY,amount)):
        movement.move(c,source.pos,1,memory,false,true);
      if(result!==OK)continue;
      if(adjacent)c.memory.lastAction=result;
      else c.memory.lastMove=result;
      c.memory.task=source===t?'DEFENSE_SUPPLY':'DEFENSE_WITHDRAW';
      if(adjacent||source===t)deliveries.set(key,reserved+amount);
      if(adjacent&&source===t)(colony.towerTransfers||=new Map()).set(t.id,amount);
      handled.add(c.name);
      require('movement.yield').hold(c);
      break;
    }
  }
}
module.exports={run};
