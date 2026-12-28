'use strict';

const config=require('core.config');

/** Entries have a fixed lifetime. Replace the oldest insertion at capacity
 * without refreshing its lifetime on reads or clearing other active routes.
 * @template T
 * @param {Map<string,T>} cache @param {string} key @param {T} value */
function remember(cache,key,value){
  if(cache.size>=config.movementCacheSize&&!cache.has(key)){
    const oldest=cache.keys().next();
    if(!oldest.done)cache.delete(oldest.value);
  }
  cache.set(key,value);
}

/** The engine omits the starting tile from both path formats. An actor
 * outside the path can only reuse step zero from that exact starting tile.
 * @param {Creep} creep */
function origin(creep){
  return creep.pos.y*50+creep.pos.x;
}

// Structures can finish or change access within the reuse interval. Query
// only the next visible tile, including a crossing into a visible neighbor.
/** @param {Room|undefined} room @param {{x:number,y:number}} step */
function blocked(room,step){
  return room && room.lookForAt(LOOK_STRUCTURES,step.x,step.y).some(s=>
    s.structureType===STRUCTURE_RAMPART ? !s.my && !s.isPublic :
      OBSTACLE_OBJECT_TYPES.some(type=>type===s.structureType));
}

module.exports={remember,origin,blocked};
