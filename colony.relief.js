'use strict';

const movement = require('defense.movement');
const runtime = require('core.runtime');

/** Candidate storage-to-storage load when a terminal endpoint is missing.
 * @param {Room} home @param {Room} room @param {BotMemory} memory @param {Map<string,number>} reservations */
function cargo(home,room,memory,reservations) {
  const bank=home.storage, dest=room.storage, donor=memory.colonies[home.name], child=memory.colonies[room.name];
  if (!bank?.my || !dest?.my || !bank.isActive() || !dest.isActive() ||
      home.terminal?.isActive() && room.terminal?.isActive() || !donor?.budget || !child?.budget) return;
  const space=dest.store.getFreeCapacity() - (reservations.get(dest.id) || 0);
  const energy=bank.store.energy - donor.budget.reserveFloor - (reservations.get('pickup:'+bank.id) || 0);
  if (space<=0 || energy<=0) return;
  const shortfall=child.budget.reserveFloor - dest.store.energy - (room.terminal?.store.energy || 0);
  if (shortfall>room.energyCapacityAvailable) return {resource:RESOURCE_ENERGY,amount:Math.min(space,energy,shortfall)};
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
      bank.store.energy<budget.reserveFloor+cost || (budget.measuredSpawnLoad || 0)>=require('core.config').maxSpawnUtilization ||
      colony.hostiles.length || !runtime.optionalWorkAllowed() || Game.time%25!==0) return null;
  const username=colony.controller.owner?.username || '';
  for (const name of Object.values(Game.map.describeExits(home.name) || {}).sort()) {
    const room=Game.rooms[name], child=memory.colonies[name], previous=child?.relief;
    if (!room?.controller?.my || !child || !movement.safe(name,memory,username)) continue;
    if (previous && (Game.creeps[previous.worker] || Game.time<=previous.readyAt+1)) continue;
    const anchor=Object.values(Game.spawns).find(s=>s.room.name===name);
    const load=cargo(home,room,memory,new Map());
    if(load && room.storage && movement.path(bank.pos,room.storage.pos,1,memory,username)){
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
  const bank=home?.storage, receiver=dest?.storage;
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
  const safe=dest?.controller?.my && receiver?.my && movement.safe(dest.name,memory,user) &&
    movement.safe(home.name,memory,user) && !creep.memory.reliefReturning;
  const resource=/** @type {ResourceConstant|undefined} */ (Object.keys(creep.store).find(k=>creep.store[/** @type {ResourceConstant} */(k)]>0));
  if(resource){
    const to=safe && receiver.store.getFreeCapacity()>0 ? receiver : bank;
    creep.memory.task=to===bank?'RETURN_RELIEF_CARGO':'DELIVER_RELIEF_CARGO';
    const amount=Math.min(creep.store[resource],to.store.getFreeCapacity()-(reservations.get(to.id)||0));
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
  if(!load || (creep.ticksToLive || 0)<120){
    localCarrier(creep,memory);
    return;
  }
  creep.memory.task='LOAD_RELIEF_CARGO';
  if(!creep.pos.inRangeTo(bank,1)){creep.memory.lastMove=movement.move(creep,bank.pos,1,memory);return;}
  const amount=Math.min(load.amount,creep.store.getFreeCapacity());
  creep.memory.lastAction=creep.withdraw(bank,load.resource,amount);
  if(creep.memory.lastAction===OK){
    const key='pickup:'+bank.id+(load.resource===RESOURCE_ENERGY?'':':'+load.resource);
    reservations.set(key,(reservations.get(key)||0)+amount);
  }
}
module.exports={request,run,haul};
