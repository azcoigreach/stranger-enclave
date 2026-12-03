'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {world,enemy,defender}=require('./defense-fixture');
const {position}=require('./harness');

function scenario(){
  const w=world(),{h,home,remote}=w;
  remote.controller.owner={username:'opponent'};
  home.room.storage.store.energy=90000;
  h.Memory.enclave.colonies[home.room.name].budget={reserveFloor:10000};
  enemy(w,remote,['work','carry','move'],{owner:{username:'opponent'}});
  const tick=()=>{h.Game.getObjectById=id=>remote.room.find(h.constants.FIND_HOSTILE_CREEPS).find(e=>e.id===id);w.observe();h.load('operations.campaign').update(h.Memory.enclave);};
  return {...w,tick};
}
test('safe mode, unaffordable boosts, and lost vision require fresh reconnaissance without a spend',()=>{
  const w=scenario(),{h,remote}=w;
  remote.controller.safeMode=25;w.tick();
  const c=h.Memory.enclave.campaign;
  assert.equal(c.reason,'ACTIVE_SAFE_MODE');assert.equal(c.spent,0);
  delete remote.controller.safeMode;
  enemy(w,remote,[...Array(8).fill({type:'heal',boost:'XLHO2',hits:100}),'move'],{owner:{username:'opponent'}});
  w.tick();assert.equal(c.reason,'UNAFFORDABLE_DEFENSE');assert.equal(c.spent,0);
  delete h.Game.rooms[remote.room.name];h.Game.time+=10;w.tick();
  assert.equal(c.reason,'FRESH_RECON_REQUIRED');assert.equal(c.recon,remote.room.name);
});
test('a persisted pair must rally before travel and withdraws together on reinforcement',()=>{
  const w=scenario(),{h,home,remote}=w;w.tick();
  const c=h.Memory.enclave.campaign;
  assert.equal(c.phase,'assembly');assert.equal(c.budget,2400);
  const colony=h.load('colony.snapshot').create(home.room);
  const pair=['first','second'].map(n=>defender(w,['ranged_attack','heal','heal','move'],n));
  for(const a of pair){a.memory.role='campaignSkirmisher';a.pos=position(24,24,home.room.name);}
  c.members.push('first');c.spent=1200;w.tick();assert.equal(c.phase,'assembly');
  c.members.push('second');c.spent=2400;pair[1].pos=position(5,5,home.room.name);
  w.tick();assert.equal(c.phase,'assembly');
  pair[1].pos=position(24,25,home.room.name);w.reset();w.tick();
  const saved=h.Memory.enclave.campaign;
  assert.equal(saved.phase,'travel');assert.equal(h.load('operations.campaign').request(colony,h.Memory.enclave),null);
  enemy(w,remote,Array(10).fill('heal'),{owner:{username:'opponent'}});
  w.tick();assert.equal(saved.phase,'withdrawal');assert.equal(saved.reason,'UNAFFORDABLE_DEFENSE');
  for(let i=0;i<4;i++){h.Game.time++;w.tick();}
  assert.equal(saved.spent,2400);assert.equal(saved.phase,'recovery');
  enemy(w,remote,['work','carry','move'],{owner:{username:'opponent'}});
  h.Game.time++;w.tick();
  assert.equal(saved.phase,'travel');assert.equal(saved.spent,2400);
  assert.deepEqual(Array.from(saved.members),['first','second']);
});

test('an exposed hauler in a different observed room can replace a protected room objective',()=>{
  const w=scenario(),{h,home,remote}=w;
  const denial=h.addRoom('W6N1',{level:1});delete denial.room.controller;
  denial.objects[h.constants.FIND_STRUCTURES]=[];delete h.Game.spawns[denial.spawn.name];
  remote.controller.safeMode=1000;
  enemy(w,denial,['carry','move'],{id:'enemy-hauler',owner:{username:'opponent'}});
  w.tick();
  const c=h.Memory.enclave.campaign;assert.equal(c.home,home.room.name);assert.equal(c.room,denial.room.name);
  assert.equal(c.objective,'enemy-hauler');assert.equal(c.reason,'VIABLE_DISRUPTION');
});
