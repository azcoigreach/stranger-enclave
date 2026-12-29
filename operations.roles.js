'use strict';
const movement=require('movement.remote');
const freight=require('movement.transport');
const cargo=require('economy.cargo');
const travel=require('economy.travel');
const scout=require('operations.scout');
const territory=require('territory.policy');

/** @param {Creep} creep @param {BotMemory} memory @param {Map<string,number>} reservations
 * @param {WorkerTurn} [work] */
function run(creep,memory,reservations,work = {}) {
  if (creep.spawning || work.assignments?.taken(creep.name) || require('movement.yield').held(creep)) return;
  if (creep.memory.role === 'scout') {scout.run(creep,memory,work);return;}
  const home=creep.memory.home || '', record=memory.colonies[home];
  const state=record && record.expansion;
  const ops=state?.remotes ?? (state?.remote ? [state.remote] : []);
  const op=creep.memory.role==='reserver'
    ? ops.find(o=>o.room===creep.memory.targetRoom && o.reason==='ACTIVE' && !o.retiring)
    : ops.find(o=>o.room===creep.memory.targetRoom && o.sourceId===creep.memory.sourceId);
  const homeRoom=Game.rooms[home];
  const carrier=creep.memory.role==='remoteHauler';
  if(carrier&&freight.enterHub(creep,memory))return;
  if(carrier&&creep.memory.recoveryHub&&freight.recover(creep,memory,reservations))return;
  if(carrier&&creep.store.energy&&!homeRoom?.controller?.my){freight.recover(creep,memory,reservations);return;}
  if (!homeRoom || !homeRoom.controller || !homeRoom.controller.my) {creep.memory.task='REMOTE_HOME_UNAVAILABLE';return;}
  const storage=homeRoom.storage?.isActive?.()===false ? undefined : homeRoom.storage;
  const hub=carrier?(storage?.pos||Object.values(Game.spawns).find(s=>s.room.name===home)?.pos):undefined;
  const energy=creep.store.getUsedCapacity(RESOURCE_ENERGY);
  if (creep.memory.role === 'remoteHauler' && !creep.store.getFreeCapacity(RESOURCE_ENERGY)) creep.memory.working=true;
  const returning=creep.memory.role === 'remoteHauler' && (creep.memory.working || !creep.store.getFreeCapacity(RESOURCE_ENERGY));
  const active=op && op.reason === 'ACTIVE' && op.room === creep.memory.targetRoom && !op.retiring &&
    territory.contains(op.room,memory.block);
  const retreat=()=>{
    if(carrier&&energy&&(!hub||!freight.returnable(creep,memory,hub))){
      freight.recover(creep,memory,reservations);return;
    }
    if(movement.travel(creep,home,memory,false,hub)===ERR_NO_PATH&&carrier&&energy)
      freight.recover(creep,memory,reservations);
  };
  if (!active || returning) {
    // A threat may clear before a partially loaded carrier reaches home.
    if (energy && creep.memory.role==='remoteHauler') creep.memory.working=true;
    if (creep.room.name!==home) work.assignments?.end(creep.name,'PREEMPTED');
    creep.memory.task=active ? 'REMOTE_RETURN' : 'REMOTE_RETREAT';
    if (creep.room.name !== home) {retreat();return;}
    if (energy && !storage?.my && creep.memory.role==='remoteHauler') {
      const colony=require('colony.snapshot').create(homeRoom);
      require('economy.hauler').deliver(creep,colony,memory.block,reservations,false,work);
      return;
    }
    if (energy && storage && storage.my) {
      const held=work.assignments?.outstanding(creep.name,'DELIVER',storage.id)||0;
      const amount=Math.min(energy,storage.store.getFreeCapacity(RESOURCE_ENERGY)-(reservations.get(storage.id)||0)-held);
      if (amount <= 0) {
        if(carrier&&storage.store.getFreeCapacity(RESOURCE_ENERGY)===0){
          freight.recover(creep,memory,reservations);
          if(creep.memory.recoveryHub)return;
        }
        creep.memory.task='REMOTE_STORAGE_FULL';return;
      }
      if (travel.blocked(creep,work,storage.id)) {creep.memory.task='REMOTE_STORAGE_BLOCKED';return;}
      creep.memory.lastAction=creep.transfer(storage,RESOURCE_ENERGY,amount);
      if (cargo.commit(work,creep,'DELIVER',storage,amount,creep.memory.lastAction,
          ()=>movement.approach(creep,storage.pos,1,memory)))
        reservations.set(storage.id,(reservations.get(storage.id)||0)+amount);
      return;
    }
    if (!energy) {
      creep.memory.working=false;
      delete creep.memory.corridor;delete creep.memory.cargoRoute;
    }
    if (!active) return;
  }
  if (!op) return;
  if (creep.room.name !== op.room) {
    // Keep collectors out of a narrow source approach until its producer is in position.
    // They wait away from the spawn, and may still recover drops after a miner dies.
    if (creep.memory.role === 'remoteHauler' && creep.room.name === home) {
      const room=Game.rooms[op.room], source=room && room.find(FIND_SOURCES).find(s => s.id === op.sourceId);
      const ready=source && (Object.values(Game.creeps).some(c => !c.spawning && c.memory.role === 'remoteMiner' &&
        c.memory.home === home && c.memory.sourceId === source.id && c.room.name === op.room && c.pos.inRangeTo(source,1)) ||
        room && room.find(FIND_DROPPED_RESOURCES).some(r => r.resourceType === RESOURCE_ENERGY && r.pos.inRangeTo(source,2)));
      if (!ready) {
        creep.memory.task='REMOTE_WAIT_PRODUCER';
        if (storage) movement.park(creep,storage.pos,memory);
        return;
      }
    }
    if(carrier){
      const source=memory.intel[op.room]?.sources?.find(s=>s.id===op.sourceId);
      const target=source&&new RoomPosition(source.x,source.y,op.room);
      if(!target||!hub||!freight.proceed(creep,memory,hub,target)){
        if(creep.room.name!==home)retreat();
        return;
      }
      delete creep.memory.parkingSpot;
      creep.memory.task='REMOTE_TRAVEL';movement.travel(creep,op.room,memory,false,target);return;
    }
    delete creep.memory.parkingSpot;
    creep.memory.task='REMOTE_TRAVEL';movement.travel(creep,op.room,memory);return;
  }
  const source=creep.room.find(FIND_SOURCES).find(s => s.id === op.sourceId);
  if (!source) {creep.memory.task='REMOTE_SOURCE_MISSING';return;}
  if (creep.memory.role === 'reserver') {
    const controller=creep.room.controller;
    if (!controller || controller.owner || controller.reservation && controller.reservation.username !== (memory.intel[home] && memory.intel[home].owner)) return;
    creep.memory.task='REMOTE_RESERVE';creep.memory.lastAction=creep.reserveController(controller);
    if (creep.memory.lastAction === ERR_NOT_IN_RANGE) movement.approach(creep,controller.pos,1,memory);
    else if (creep.memory.lastAction === OK && controller.reservation && creep.pos.inRangeTo(controller,1)) {
      const key = 'sign:' + controller.id;
      if (!reservations.has(key)) {
        reservations.set(key, 1);
        require('reporting.signs').remote(creep, controller, ops);
      }
    }
  } else if (creep.memory.role === 'remoteMiner') {
    const info=memory.intel[op.room], slots=info && info.sources && info.sources.find(s => s.id === source.id);
    // Protect both incumbents and other miners still approaching a valid
    // station. The source alone cannot distinguish multiple usable tiles.
    const others=Object.values(Game.creeps).filter(c=>c.name!==creep.name && c.room.name===op.room);
    const spot=creep.memory.miningSpot;
    const positions=slots?.slots || [];
    const key=(/** @type {{x:number,y:number}} */ p)=>'station:'+op.room+':'+(50*p.y+p.x);
    const free=positions.filter(p=>!reservations.has(key(p)) && !others.some(c=>{
      if(c.pos.x===p.x && c.pos.y===p.y)return true;
      const job=work.assignments?.current(c.name);
      return job?.type==='STATION' && job.priority===50*p.y+p.x;
    }));
    const slot=positions.find(p=>creep.pos.x===p.x && creep.pos.y===p.y) ||
      free.find(p=>p.x===spot?.x && p.y===spot.y) || free[0];
    if (!slot) {delete creep.memory.miningSpot;creep.memory.task='REMOTE_WAIT_MINING_SPACE';return;}
    creep.memory.miningSpot={x:slot.x,y:slot.y};
    reservations.set(key(slot),1);
    creep.memory.task='REMOTE_HARVEST';creep.memory.lastAction=creep.harvest(source);
    const status=creep.pos.x===slot.x && creep.pos.y===slot.y ? OK :
      movement.approach(creep,new RoomPosition(slot.x,slot.y,op.room),0,memory);
    cargo.station(work,creep,source,slot,status);
  } else if (creep.memory.role === 'remoteHauler') {
    const saved=work.assignments?.current(creep.name);
    const held=(/** @type {Resource} */ r)=>(reservations.get(r.id)||0) +
      (work.assignments?.outstanding(creep.name,'COLLECT',r.id)||0);
    const drops=creep.room.find(FIND_DROPPED_RESOURCES).filter(r => r.resourceType === RESOURCE_ENERGY && r.pos.inRangeTo(source,2) &&
      r.amount>held(r) && !travel.blocked(creep,work,r.id));
    const drop=drops.find(r=>saved?.type==='COLLECT' && r.id===saved.target) ||
      drops.sort((a,b)=>creep.pos.getRangeTo(a)-creep.pos.getRangeTo(b) || a.id.localeCompare(b.id))[0];
    if (drop) {
      if(!hub||(energy>0||creep.pos.inRangeTo(drop,1))&&!freight.canLoad(creep,memory,hub)){
        work.assignments?.end(creep.name,'PREEMPTED');
        if(energy)creep.memory.working=true;
        creep.memory.task='REMOTE_RETREAT';retreat();return;
      }
      const amount=Math.min(creep.store.getFreeCapacity(RESOURCE_ENERGY),drop.amount-held(drop));
      creep.memory.task='REMOTE_PICKUP';creep.memory.lastAction=creep.pickup(drop);
      if (cargo.commit(work,creep,'COLLECT',drop,amount,creep.memory.lastAction,
          ()=>movement.approach(creep,drop.pos,1,memory)))
        reservations.set(drop.id,(reservations.get(drop.id)||0)+amount);
    } else if (energy) {creep.memory.working=true;creep.memory.task='REMOTE_RETURN';retreat();}
    else {creep.memory.task='REMOTE_WAIT_OUTPUT';movement.approach(creep,source.pos,2,memory);}
  }
}
module.exports={run};
