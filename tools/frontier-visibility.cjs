'use strict';

// The engine and standalone tools can resolve different Lodash versions.
// Select by value explicitly and keep both mutable engine views isolated.
module.exports=function visibility(user,objects,rooms){
  const entries=Object.entries(objects);
  // Dead scouts leave tombstones with an owner ID but no vision.
  const owned=entries.filter(([,o])=>o.user===user&&o.type!=='tombstone');
  const visible=new Set(owned.map(([,o])=>o.room));
  return {
    visible,
    userObjects:structuredClone(Object.fromEntries(owned)),
    roomObjects:structuredClone(Object.fromEntries(entries.filter(([,o])=>visible.has(o.room)))),
    rooms:Object.fromEntries(Object.entries(rooms).filter(([,room])=>visible.has(room._id))),
  };
};
