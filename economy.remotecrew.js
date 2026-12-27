'use strict';
const config=require('core.config');
/** @type {BodyPartConstant[]} */
const miner=[WORK,WORK,WORK,WORK,WORK,MOVE,MOVE,MOVE,MOVE,MOVE];
/** @type {BodyPartConstant[]} */
const reserver=[CLAIM,CLAIM,MOVE,MOVE];
/** @param {BodyPartConstant[]} body */
function price(body){return body.reduce((n,p)=>n+BODYPART_COST[p],0);}
/** @param {number} carry @returns {BodyPartConstant[]} */
function hauler(carry){return Array.from({length:carry},()=>[CARRY,MOVE]).flat();}
/** @param {Room} room @param {IntelRecord|undefined} intel */
function reservationTicks(room,intel){
  return intel?.reservation===room.controller?.owner?.username ? Math.max(0,(intel?.reservationUntil || 0)-Game.time) : 0;
}
/** Quote exactly the bodies the spawn coordinator would buy, accounting for arrivals,
 * near-death replacements and the expiry of an existing room reservation.
 * @param {Room} room @param {RemoteOperation} op @param {IntelRecord|undefined} intel @param {ColonyRecord} rec @param {Creep[]} [roster] */
function crew(room,op,intel,rec,roster=Object.values(Game.creeps)){
  let mining=false,reserved=false,carry=0;
  for(const c of roster){
    const m=c.memory;
    if(m.home!==room.name || m.targetRoom!==op.room || !c.spawning &&
        (c.ticksToLive || 0)<=c.body.length*CREEP_SPAWN_TIME+op.travel+20)continue;
    if(m.role==='reserver' && (c.spawning || c.getActiveBodyparts(CLAIM)>0))reserved=true;
    if(m.sourceId!==op.sourceId)continue;
    if(m.role==='remoteMiner' && (c.spawning || c.getActiveBodyparts(WORK)>0))mining=true;
    if(m.role==='remoteHauler')carry+=c.getActiveBodyparts(CARRY);
  }
  const pending=rec.pendingRemote;
  if(pending && pending.until>=Game.time && pending.room===op.room && !Game.creeps[pending.name]){
    if(pending.role==='reserver')reserved=true;
    if(pending.sourceId===op.sourceId){
      if(pending.role==='remoteMiner')mining=true;
      if(pending.role==='remoteHauler')carry+=pending.carry;
    }
  }
  const remaining=reservationTicks(room,intel);
  const reserve=op.reserve!==false && room.energyCapacityAvailable>=price(reserver) && !reserved &&
    remaining<=Math.max(config.reservationLeadTicks,op.travel+reserver.length*CREEP_SPAWN_TIME+20);
  const pairs=Math.min(12,Math.floor(room.energyCapacityAvailable/100),Math.max(0,op.carry-carry));
  const hauling=Math.max(0,op.carry-carry)*price([CARRY,MOVE]);
  return {mining,carry,reserve,pairs,hauling,minerCost:mining ? 0 : price(miner),reserveCost:reserve ? price(reserver) : 0};
}
module.exports={crew,miner,reserver,hauler,price,reservationTicks};
