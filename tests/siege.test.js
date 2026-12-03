'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {world}=require('./defense-fixture');
const {position}=require('./harness');

test('depleted, one-shot and sustained towers have different approach exposure',()=>{
  const {h}=world(),pos=position(10,10,'W4N1'),path=[position(30,10,'W4N1'),pos];
  const estimate=(energy)=>h.load('operations.siege').exposure([{pos,store:{energy}}],path,24,10);
  assert.equal(estimate(0),0);assert.equal(estimate(10),150);assert.ok(estimate(30)>=1000);
});
test('only a useful reachable opening competes, and measured repair can change the choice',()=>{
  const w=world(),{h,home,remote}=w;w.observe();
  const room=remote.room.name,make=(id,type,x,y,hits)=>({id,structureType:type,pos:position(x,y,room),hits});
  const spawn=make('target','spawn',15,15,5000),cheap=make('a','constructedWall',12,14,600),
    larger=make('b','rampart',12,16,1200),useless=make('dead','constructedWall',20,10,10);
  const walls=[cheap,larger,useless];
  remote.objects[h.constants.FIND_STRUCTURES]=[spawn,...walls];
  h.context.PathFinder.search=(from,goal,opts)=>{
    const grid=opts.roomCallback(room);
    const blocked=goal.pos.x===15&&[cheap,larger].every(wall=>grid.get(wall.pos.x,wall.pos.y)===255);
    return {incomplete:blocked,path:[goal.pos],cost:5};
  };
  const c={home:home.room.name,room,rally:{x:25,y:25},assault:{repair:{}}};
  const choose=()=>h.load('operations.siege').opening(c,spawn,[spawn,...walls],h.Memory.enclave)?.target.id;
  assert.equal(choose(),'a');c.assault.repair.a=309;assert.equal(choose(),'b');
  c.assault.repair.b=310;c.assault.repair.a=320;assert.equal(choose(),undefined);
});
test('missing vision records unknown, and only a later visible absence confirms destruction',()=>{
  const w=world(),{h,home,remote}=w;w.observe();const m=h.Memory.enclave;
  const c={phase:'travel',room:remote.room.name,home:home.room.name,assault:{spawn:'old',status:'present'}};
  delete h.Game.rooms[c.room];h.load('operations.siege').update(c,m,[]);
  assert.equal(c.assault.status,'unknown');assert.equal(c.assault.confirmed,undefined);
  h.Game.time++;h.Game.rooms[c.room]=remote.room;w.observe();h.load('operations.siege').update(c,m,[]);
  assert.equal(c.assault.status,'destroyed');assert.equal(c.assault.confirmed,h.Game.time);
});
