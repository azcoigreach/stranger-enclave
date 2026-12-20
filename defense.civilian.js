'use strict';
const movement=require('defense.movement');
const roles=['bootstrap','miner','hauler','distributor','engineer','remoteMiner','remoteHauler','reserver','passageWorker'];
/** Own the entire civilian turn during evacuation/return. Persist the original
 * work room across resets; a fallback becoming threatened forces reassessment.
 * @param {Creep} creep @param {BotMemory} memory @returns {boolean} */
function run(creep,memory){
  if(creep.spawning||!roles.includes(creep.memory.role||''))return false;
  const home=creep.memory.home||'',username=movement.username(creep,memory);
  const work=creep.memory.targetRoom||home,states=memory.defense?.rooms||{};
  const remoteIncident=work!==home && !Game.rooms[work]?.controller?.my && states[work] && states[work].mode!=='clear';
  let evacuation=creep.memory.evacuation;
  // Release home workers held by an older policy, including after a deployment/reset.
  if(work===home && creep.room.name===home && creep.room.controller?.my){
    delete creep.memory.evacuation;return false;
  }
  if(!evacuation && !remoteIncident)return false;
  if(!evacuation)evacuation=creep.memory.evacuation={room:work,incident:work};
  const homeRoom=Game.rooms[home];
  const anchor=homeRoom?.controller?.my && (Object.values(Game.spawns).find(s=>s.room.name===home)?.pos ||
    homeRoom.storage?.pos || homeRoom.controller.pos);
  const canReturn=!remoteIncident && movement.safe(work,memory,username);
  if(evacuation.rallied && canReturn && work!==home){
    if(creep.room.name===work){delete creep.memory.evacuation;delete creep.memory.parkingSpot;return false;}
    creep.memory.task='DEFENSE_SAFE_RETURN';
    creep.memory.lastMove=movement.move(creep,new RoomPosition(25,25,work),20,memory);return true;
  }
  if(remoteIncident && creep.room.name!==home)delete evacuation.rallied;
  delete evacuation.fallback;
  if(anchor && creep.room.name===home){
    evacuation.fallback=home;
    creep.memory.task='DEFENSE_RENDEZVOUS';
    require('movement.remote').park(creep,anchor,memory,true);
    const spot=creep.memory.parkingSpot;
    if(spot && creep.pos.getRangeTo(spot.x,spot.y)===0)evacuation.rallied=true;
    else if(!spot){
      const interior=creep.pos.x>0 && creep.pos.x<49 && creep.pos.y>0 && creep.pos.y<49;
      if(interior && creep.pos.inRangeTo(anchor,2) && !creep.room.find(FIND_HOSTILE_CREEPS).some(c=>
        require('defense.threat').armed(c) && creep.pos.inRangeTo(c,c.getActiveBodyparts(RANGED_ATTACK)>0?4:2)))evacuation.rallied=true;
      else creep.memory.lastMove=movement.move(creep,anchor,2,memory,false,true);
    }
  }else if(anchor){
    const result=movement.move(creep,anchor,6,memory,false,true);
    creep.memory.lastMove=result;
    if(result===OK || result===ERR_TIRED){evacuation.fallback=home;creep.memory.task='DEFENSE_EVACUATE';}
  }
  if(!evacuation.fallback){creep.memory.task='DEFENSE_NO_SAFE_FALLBACK';flee(creep,memory);}
  const state=states[evacuation.incident];
  if(state && evacuation.fallback && !state.fallbacks.includes(home))state.fallbacks.push(home);
  return true;
}
/** No safe room is not permission to continue mining. Make a local escape from
 * immediate combat range, rejecting incomplete searches and forbidden rooms.
 * @param {Creep} creep @param {BotMemory} memory */
function flee(creep,memory){
  if(creep.fatigue||!require('territory.policy').contains(creep.room.name,memory.block))return;
  const hostiles=creep.room.find(FIND_HOSTILE_CREEPS).filter(require('defense.threat').armed);if(!hostiles.length)return;
  creep.memory.lastMove=movement.flee(creep,hostiles.map(c=>({pos:c.pos,range:5})));
}
module.exports={run,flee};
