'use strict';
const travel = require('economy.travel');

/** Existing dispatchers own selection and the tick-local reservation map.
 * Only in-flight trips need a persistent record. Creep IDs protect against
 * replacement under the same name. Quantities are in energy units.
 * @param {WorkerTurn} work @param {Creep} creep @param {string} type
 * @param {{id:string,pos:RoomPosition}} target @param {number} amount
 * @param {number} result @param {()=>number} move */
function commit(work,creep,type,target,amount,result,move) {
  const jobs=work.assignments;
  if (result===ERR_NOT_IN_RANGE) {
    const status=move();
    if (status===ERR_NO_PATH) {
      creep.memory.inaccessible={id:target.id,tick:Game.time};
      jobs?.end(creep.name,'BLOCKED');
      return false;
    }
    if (status===OK || status===ERR_TIRED || status===ERR_BUSY) {
      // A tired or blocked carrier can remember a destination, but it
      // must leave delivery capacity available for a moving teammate.
      // Storage exchanges must be accepted by both actors before a pickup is held.
      const reserve=status===OK || (type==='COLLECT' && !require('movement.yield').storageWaiting(creep));
      travel.coordinator(work).track(creep,type,target.id,reserve ? amount : 0,creep.pos.getRangeTo(target),0);
      return reserve;
    }
  }
  const old=jobs?.current(creep.name);
  if (old) jobs?.end(creep.name,result!==OK ? 'REJECTED' :
    old.type===type && old.target===target.id ? 'COMPLETE' : 'PRIORITY');
  return result===OK;
}

/** Slot ownership stays with the mining allocator. Record its exact approach
 * so a handoff or retreat cannot carry the previous trip into a new source.
 * @param {WorkerTurn} work @param {Creep} creep @param {Source} source
 * @param {{x:number,y:number}} pos @param {number} status */
function station(work,creep,source,pos,status) {
  const left=creep.pos.getRangeTo(pos.x,pos.y);
  if (!left || status===ERR_NO_PATH) {
    work.assignments?.end(creep.name,left ? 'BLOCKED' : 'COMPLETE');
    return;
  }
  travel.coordinator(work).track(creep,'STATION',source.id,0,left,pos.y*50+pos.x);
}

module.exports={commit,station};
