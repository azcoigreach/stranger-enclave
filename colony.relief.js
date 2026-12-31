'use strict';

const movement = require('defense.movement');
const runtime = require('core.runtime');
const growth = require('economy.growth');
const config = require('core.config');

/** Pick a usable endpoint before a young colony has storage. The room's workers consume buffer energy.
 * @param {Room} room @param {ReadonlyMap<string,number>} reservations */
function receiver(room,reservations) {
  if (room.storage?.my && room.storage.isActive()) return room.storage;
  const consumers=Object.values(Game.creeps).filter(c=>c.room.name===room.name && !c.spawning && c.memory.role==='bootstrap');
  const targets=[...room.find(FIND_STRUCTURES).filter(s=>
    (s.structureType===STRUCTURE_CONTAINER && consumers.some(c=>c.pos.inRangeTo(s,3))) ||
    ((s.structureType===STRUCTURE_SPAWN || s.structureType===STRUCTURE_EXTENSION) && s.my && s.isActive?.()!==false)),...consumers];
  return targets.filter(s=>'store' in s && s.store.getFreeCapacity(RESOURCE_ENERGY)>(reservations.get(s.id)||0))
    .map(s=>/** @type {Creep|StructureSpawn|StructureExtension|StructureContainer} */(s))
    .sort((a,b)=>(b.store.getFreeCapacity(RESOURCE_ENERGY)-(reservations.get(b.id)||0))-
      (a.store.getFreeCapacity(RESOURCE_ENERGY)-(reservations.get(a.id)||0)) || a.id.localeCompare(b.id))[0];
}

/** Read-only capacity for one ground load, including the receiver chosen by
 * the carrier and the shared tick's pickup and delivery reservations.
 * @param {Room} home @param {Room} room @param {BotMemory} memory @param {ReadonlyMap<string,number>} reservations */
function groundCapacity(home,room,memory,reservations) {
  const bank=home.storage, dest=receiver(room,reservations), donor=memory.colonies[home.name], child=memory.colonies[room.name];
  if (!bank?.my || !dest || !bank.isActive() ||
      home.terminal?.isActive() && room.terminal?.isActive() || !donor?.budget || !child) return;
  // Older saved hub assignments have only the donor reserve. An explicit zero share stays zero.
  const reserve=donor.forwardReserve ?? 0;
  const share=Math.min(child.forwardCash ?? reserve,reserve);
  if (!room.storage && (child.groundHub!==home.name || share<=0)) return;
  const cash=bank.store.energy-(reservations.get('pickup:'+bank.id) || 0);
  const spare=room.storage ? growth.importTarget(donor) : growth.target(donor,cash)+(reserve-share);
  const space=dest.store.getFreeCapacity(RESOURCE_ENERGY) - (reservations.get(dest.id) || 0);
  const energy=cash-spare;
  if (space<=0 || energy<=0) return;
  const shortfall=room.storage ? growth.supplyTarget(child)-dest.store.energy-(room.terminal?.store.energy || 0) : child.growth?.importNeed || 0;
  const minimum=room.storage ? Math.max(1,Math.min(1000,room.energyCapacityAvailable)) : 1;
  const allowance=room.storage ? require('economy.supply').allowance(child,home.name) : share;
  return {dest,bank,space,energy,amount:shortfall>=minimum ? Math.min(space,energy,shortfall,allowance) : 0};
}

/** Candidate storage-to-storage load when a terminal endpoint is missing.
 * @param {Room} home @param {Room} room @param {BotMemory} memory @param {Map<string,number>} reservations */
function cargo(home,room,memory,reservations) {
  const ground=groundCapacity(home,room,memory,reservations);
  if (!ground) return;
  if (ground.amount>0) return {resource:RESOURCE_ENERGY,amount:ground.amount};
  const donor=memory.colonies[home.name], child=memory.colonies[room.name];
  if (!room.storage || !child.budget) return;
  const {bank,space}=ground;
  for (const [key,goal] of Object.entries(child.industry?.demand || {})){
    const resource=/** @type {ResourceConstant} */ (key);
    if(resource===RESOURCE_ENERGY)continue;
    const missing=goal - (child.industry?.stock[resource] || 0) - (child.industry?.transit[resource] || 0);
    const spare=(bank.store[resource] || 0) - (donor.industry?.demand[resource] || 0) -
      (reservations.get('pickup:'+bank.id+':'+resource) || 0);
    const amount=Math.min(space,missing,spare);
    if(amount>0)return {resource,amount};
  }
}

/** Send one generalist to a neighboring owned spawn that cannot yet support
 * specialists, or that has lost its local workforce. It joins the child's
 * workforce permanently. The live worker and the accepted spawn share one slot.
 * @param {ColonySnapshot} colony @param {BotMemory} memory @param {ColonyRecord} record
 * @returns {SpawnRequest|null} */
function request(colony,memory,record) {
  const home=colony.room, bank=home.storage, budget=record.budget;
  const spawn=colony.spawns.find(s=>!s.spawning);
  const unit=[WORK,CARRY,MOVE], cost=600;
  if (!spawn || !bank?.my || !budget || home.energyAvailable<cost ||
      bank.store.energy<growth.target(record)+cost || (budget.measuredSpawnLoad || 0)>=config.maxSpawnUtilization ||
      colony.hostiles.length || !runtime.optionalWorkAllowed() || !require('core.cpu').slot('relief',home.name)) return null;
  const username=colony.controller.owner?.username || '';
  for (const name of Object.values(Game.map.describeExits(home.name) || {}).sort()) {
    const room=Game.rooms[name], child=memory.colonies[name], previous=child?.relief;
    if (!room?.controller?.my || !child || !movement.safe(name,memory,username)) continue;
    if (previous && (Game.creeps[previous.worker] || Game.time<=previous.readyAt+1)) continue;
    const anchor=Object.values(Game.spawns).find(s=>s.room.name===name);
    const load=cargo(home,room,memory,new Map());
    const endpoint=load && receiver(room,new Map());
    if(load && endpoint && movement.path(bank.pos,endpoint.pos,1,memory,username)){
      return {role:'reliefCarrier',targetRoom:name,body:Array.from({length:6},()=>[CARRY,MOVE]).flat(),
        priority:4,reason:'GROUND_SUPPLY'};
    }
    if (!anchor) continue;
    const local=Object.values(Game.creeps).filter(c=>c.memory.home===name && ['bootstrap','miner'].includes(c.memory.role || ''));
    const window=child.economy?.lastWindow;
    const struggling=room.energyCapacityAvailable<550 && window && window.harvested<window.ticks*5 &&
      (room.find(FIND_MY_CONSTRUCTION_SITES).length || room.controller.ticksToDowngrade<5000);
    if (!struggling && (local.length || room.energyAvailable>=200)) continue;
    if (!movement.path(spawn.pos,anchor.pos,2,memory,username)) continue;
    return {role:'reliefWorker',targetRoom:name,body:[...unit,...unit,...unit],priority:4,reason:'NEIGHBOR_RECOVERY'};
  }
  return null;
}

/** @param {Creep} creep @param {BotMemory} memory */
function run(creep,memory) {
  if (creep.spawning) return;
  const target=creep.memory.targetRoom || '',home=creep.memory.home || '';
  const anchor=Object.values(Game.spawns).find(s=>s.room.name===target);
  const username=movement.username(creep,memory);
  if (anchor && movement.safe(target,memory,username)) {
    if (creep.room.name!==target || [0,49].includes(creep.pos.x) || [0,49].includes(creep.pos.y)) {
      creep.memory.task='TRAVEL_TO_ASSIST';
      creep.memory.lastMove=movement.move(creep,anchor.pos,1,memory);
      if (creep.memory.lastMove!==ERR_NO_PATH || creep.room.name!==home) return;
    } else {
      creep.memory.home=target;
      creep.memory.role='bootstrap';
      delete creep.memory.targetRoom;
      return;
    }
  }
  if (creep.room.name===home) {
    creep.memory.role='bootstrap';
    delete creep.memory.targetRoom;
  } else {
    const fallback=Game.rooms[home]?.controller;
    if(fallback?.my) creep.memory.lastMove=movement.move(creep,fallback.pos,3,memory);
  }
}
/** A returned shuttle may already be working locally. Only draw from a
 * fully served source after relief wins spawn arbitration. Exclude pending
 * bodies, outbound cargo, committed pickups and expiring replacements.
 * @param {ColonySnapshot} colony @param {BotMemory} memory @param {string} target
 * @param {number} required */
function reuse(colony,memory,target,required){
  const viable=require('economy.production').viable;
  const demand=require('economy.demand');
  for(const source of colony.demand?.sources || []){
    if(!source.reachable)continue;
    const crew=colony.workers.filter(c=>c.memory.role==='hauler' && c.memory.sourceId===source.id &&
      demand.canCarry(c) && viable(c,source.haulTravel ?? source.travel));
    const spare=crew.reduce((n,c)=>n+c.getActiveBodyparts(CARRY),0)-source.carry;
    if(spare<required)continue;
    const carrier=crew.find(c=>{
      const size=c.getActiveBodyparts(CARRY);
      return size>=required && size<=spare && c.getActiveBodyparts(MOVE)>=size &&
        !c.store.getUsedCapacity() && !c.fatigue && (c.ticksToLive || 0)>=config.reliefMinimumLife &&
        !memory.assignments?.jobs['@'+c.name] && memory.passage?.worker!==c.name;
    });
    if(!carrier)continue;
    carrier.memory.role='reliefCarrier';
    carrier.memory.targetRoom=target;
    delete carrier.memory.sourceId;
    delete carrier.memory.reliefReturning;
    memory.colonies[target].relief={worker:carrier.name,sponsor:colony.room.name,readyAt:Game.time};
    colony.workers=colony.workers.filter(c=>c!==carrier);
    return carrier;
  }
}

/** Release the delivery assignment and give a returning carrier local work.
 * @param {Creep} creep @param {BotMemory} memory */
function localCarrier(creep,memory){
  const child=memory.colonies[creep.memory.targetRoom || ''];
  if(child?.relief?.worker===creep.name)delete child.relief;
  creep.memory.home=creep.room.name;
  creep.memory.sourceId=creep.room.find(FIND_SOURCES)[0]?.id;
  creep.memory.role=creep.memory.sourceId?'hauler':'distributor';
  delete creep.memory.targetRoom;
  delete creep.memory.reliefReturning;
}

/** @param {Creep} creep @param {BotMemory} memory @param {Map<string,number>} reservations */
function haul(creep,memory,reservations){
  if(creep.spawning)return;
  const home=Game.rooms[creep.memory.home || ''],dest=Game.rooms[creep.memory.targetRoom || ''];
  const bank=home?.storage, endpoint=dest && receiver(dest,reservations);
  if(!bank?.my){
    if(creep.room.controller?.my){
      const storage=creep.room.storage;
      const resource=/** @type {ResourceConstant|undefined} */ (Object.keys(creep.store).find(k=>creep.store[/** @type {ResourceConstant} */(k)]>0));
      if(resource && storage?.my && storage.store.getFreeCapacity()>0){
        if(creep.transfer(storage,resource)===ERR_NOT_IN_RANGE)movement.move(creep,storage.pos,1,memory);
      }else localCarrier(creep,memory);
    }
    return;
  }
  const user=movement.username(creep,memory);
  const safe=dest?.controller?.my && movement.safe(dest.name,memory,user) &&
    movement.safe(home.name,memory,user) && !creep.memory.reliefReturning;
  const resource=/** @type {ResourceConstant|undefined} */ (Object.keys(creep.store).find(k=>creep.store[/** @type {ResourceConstant} */(k)]>0));
  if(resource){
    const to=safe && endpoint && (resource===RESOURCE_ENERGY || endpoint===dest.storage) &&
      (endpoint.store.getFreeCapacity(resource)||0)>(reservations.get(endpoint.id)||0) ? endpoint : bank;
    creep.memory.task=to===bank?'RETURN_RELIEF_CARGO':'DELIVER_RELIEF_CARGO';
    const amount=Math.min(creep.store[resource],(to.store.getFreeCapacity(resource)||0)-(reservations.get(to.id)||0));
    if(amount<=0)return;
    if(creep.room.name!==to.room.name || !creep.pos.inRangeTo(to,1)){
      creep.memory.lastMove=movement.move(creep,to.pos,1,memory);
      if(creep.memory.lastMove===ERR_NO_PATH && to!==bank)creep.memory.reliefReturning=true;
      return;
    }
    creep.memory.lastAction=creep.transfer(to,resource,amount);
    if(creep.memory.lastAction===OK)reservations.set(to.id,(reservations.get(to.id)||0)+amount);
    return;
  }
  if(creep.room.name!==home.name){
    creep.memory.task='RETURN_FOR_RELIEF';
    creep.memory.lastMove=movement.move(creep,bank.pos,1,memory);
    return;
  }
  const load=safe && cargo(home,dest,memory,reservations);
  if(!load || (creep.ticksToLive || 0)<config.reliefMinimumLife){
    localCarrier(creep,memory);
    return;
  }
  creep.memory.task='LOAD_RELIEF_CARGO';
  if(!creep.pos.inRangeTo(bank,1)){creep.memory.lastMove=movement.move(creep,bank.pos,1,memory);return;}
  const amount=Math.min(load.amount,creep.store.getFreeCapacity());
  creep.memory.lastAction=creep.withdraw(bank,load.resource,amount);
  if(creep.memory.lastAction===OK){
    if(dest.storage && load.resource===RESOURCE_ENERGY)
      require('economy.supply').sent(memory,dest.name,home.name,amount);
    if(!dest.storage && load.resource===RESOURCE_ENERGY){
      const donor=memory.colonies[home.name], child=memory.colonies[dest.name];
      const used=Math.min(amount,child.forwardCash ?? donor.forwardReserve ?? 0);
      donor.forwardReserve=Math.max(0,(donor.forwardReserve || 0)-used);
      if(child.forwardCash!==undefined)child.forwardCash-=used;
    }
    const key='pickup:'+bank.id+(load.resource===RESOURCE_ENERGY?'':':'+load.resource);
    reservations.set(key,(reservations.get(key)||0)+amount);
  }
}
module.exports={request,reuse,run,haul,receiver,groundCapacity};
