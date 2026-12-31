'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const visibility=require('../tools/frontier-visibility.cjs');

test('frontier replay exposes only rooms with living scouts or other owned objects',()=>{
  const rooms={home:{_id:'home'},frontier:{_id:'frontier'},lost:{_id:'lost'}};
  const objects={
    spawn:{user:'me',room:'home',type:'spawn'},
    scout:{user:'me',room:'frontier',type:'creep'},
    enemy:{user:'other',room:'frontier',type:'creep'},
    source:{room:'home',type:'source'},
    grave:{user:'me',room:'lost',type:'tombstone'},
    hidden:{user:'other',room:'lost',type:'creep'},
  };
  const view=visibility('me',objects,rooms);
  assert.deepEqual(Object.keys(view.userObjects),['spawn','scout']);
  assert.deepEqual(Object.keys(view.roomObjects),['spawn','scout','enemy','source']);
  assert.deepEqual(Object.keys(view.rooms),['home','frontier']);
  assert.deepEqual([...view.visible],['home','frontier']);
  view.userObjects.scout.room='lost';
  assert.equal(view.roomObjects.scout.room,'frontier');
  assert.equal(objects.scout.room,'frontier');
  objects.scout.type='tombstone';
  const next=visibility('me',objects,rooms);
  assert.deepEqual([...next.visible],['home']);
  assert.deepEqual(Object.keys(next.rooms),['home']);
  assert.deepEqual(Object.keys(next.roomObjects),['spawn','source']);
});

test('an empty highway has vision only while the lone scout is there',()=>{
  const rooms={ring:{_id:'ring'}};
  const scout={_id:'solo',user:'me',room:'ring',type:'creep'};
  const empty=visibility('me',{},rooms);
  assert.equal(empty.visible.size,0);
  const crossing=visibility('me',{solo:scout},rooms);
  assert.deepEqual([...crossing.visible],['ring']);
  assert.deepEqual(crossing.roomObjects,{solo:scout});
  assert.deepEqual(crossing.rooms,rooms);
  const after=visibility('me',{solo:{...scout,type:'tombstone'}},rooms);
  assert.equal(after.visible.size,0);
  assert.deepEqual(after.roomObjects,{});
});
