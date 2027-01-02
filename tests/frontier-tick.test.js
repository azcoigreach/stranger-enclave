'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {finishTick}=require('../tools/frontier-tick.cjs');

test('a scheduled highway with no objects completes its tick before the scout arrives',async()=>{
  const scout={_id:'solo',type:'creep',room:'home',x:49};
  const move={solo:{move:{direction:3}}};
  const perRoom={ring:{me:{objects:{}}},home:{me:{objects:move}}};
  const rooms={ring:{_id:'ring'},home:{_id:'home'}};
  const calls=[];
  await finishTick({
    objects:{solo:scout},perRoom,rooms,users:{me:{}},terrainMap:{ring:'0',home:'0'},gameTime:42,
    async processRoom(name,data){
      calls.push(name);
      assert.equal(data.gameTime,42);
      assert.deepEqual(data.intents.users,perRoom[name]);
      assert.deepEqual(data.roomObjects,name==='ring'?{}:{solo:scout});
      if(name==='home'){
        await Promise.resolve();
        scout.interRoom={room:'ring',x:0};
      }
    },
  });
  assert.deepEqual(calls,['ring','home']);
  assert.deepEqual(scout,{_id:'solo',type:'creep',room:'ring',x:0});
});
