'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,position}=require('./harness');

test('reuse source terrain but refresh structures, capacity and danger on every sighting',()=>{
  const h=harness(),{room,objects}=h.addRoom();
  h.load('core.memory').initialize();
  const source=objects[h.constants.FIND_SOURCES][0];
  let reads=0;
  room.getTerrain=()=>({get(x,y){reads++;return x===19&&y===19?1:0;}});
  const observe=()=>{
    h.Game.time++;
    h.load('territory.intel').observe(room,h.Memory.enclave);
    return h.Memory.enclave.intel[room.name];
  };
  assert.equal(observe().sources[0].slots.length,7);
  assert.equal(reads,16);
  objects[h.constants.FIND_STRUCTURES].push({structureType:'constructedWall',pos:position(19,20,room.name)});
  objects[h.constants.FIND_HOSTILE_CREEPS]=[{id:'raider',body:[{type:'attack',hits:100}],pos:position(21,20,room.name),owner:{username:'other'}}];
  source.energyCapacity=1500;
  const intel=observe();
  assert.equal(intel.sources[0].slots.length,6);
  assert.equal(intel.sources[0].capacity,1500);
  assert.ok(intel.unsafeUntil>h.Game.time);
  assert.equal(reads,16);
  objects[h.constants.FIND_STRUCTURES].pop();
  assert.equal(observe().sources[0].slots.length,7);
  h.Game.time+=5;
  room.getTerrain=()=>({get(){reads++;return 0;}});
  assert.equal(observe().sources[0].slots.length,8);
  assert.equal(reads,32);
  h.reset();
  assert.equal(observe().sources[0].slots.length,8);
  assert.equal(reads,48);
});
