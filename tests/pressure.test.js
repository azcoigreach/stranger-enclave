'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {world,defender}=require('./defense-fixture');
function setup(){
  const w=world(),{h,home,remote}=w;remote.controller.owner={username:'opponent'};
  remote.controller.level=2;remote.controller.ticksToDowngrade=400;
  home.room.energyCapacityAvailable=7800;
  const m=h.Memory.enclave;
  m.colonies[home.room.name].budget={reserveFloor:10000};
  const guard=defender(w,['heal','ranged_attack','move'],'guard',remote);
  guard.pos=remote.controller.pos;
  const c=m.campaign={phase:'recovery',members:['guard'],room:remote.room.name,home:home.room.name,owner:'opponent',
    budget:1200,spent:1200,lossLimit:1,rally:{x:24,y:24}};
  const tick=()=>{w.observe();h.load('operations.pressure').update(m);};
  tick();
  const claimer=defender(w,['claim','move'],'claim',remote);claimer.memory.role='pressureClaimer';
  claimer.pos={...remote.controller.pos,isNearTo:()=>true};claimer.attackController=()=>0;
  c.pressure.roster.claim={role:'pressureClaimer',expires:600};
  return {...w,c,claimer,tick};
}
test('an accepted intent waits for a blocked timer and a later observed level change',()=>{
  const {h,remote,c,tick}=setup();tick();assert.equal(c.pressure.attempts,1);
  h.Game.time++;remote.controller.upgradeBlocked=1000;remote.controller.ticksToDowngrade=50;tick();
  assert.equal(c.pressure.level,2);assert.equal(c.pressure.attempts,1);
  h.Game.time+=50;remote.controller.level=1;remote.controller.ticksToDowngrade=10000;remote.controller.upgradeBlocked=950;tick();
  assert.equal(c.pressure.transition.from,2);assert.equal(c.pressure.level,1);assert.equal(c.pressure.attempts,1);
});
test('invalid actions, resumed upgrades, escort death and ownership changes stop pressure',()=>{
  for(const cause of ['invalid','upgrade','escort','owner']){
    const {h,remote,c,claimer,tick}=setup();h.Game.time++;
    remote.controller.ticksToDowngrade--;
    if(cause==='invalid')claimer.attackController=()=>-7;
    if(cause==='upgrade')remote.controller.ticksToDowngrade+=100;
    if(cause==='escort')delete h.Game.creeps.guard;
    if(cause==='owner')remote.controller.owner.username='someoneElse';
    tick();assert.equal(c.phase,'pressureStopped',cause);assert.equal(c.pressure.attempts,Number(cause==='invalid'));
    assert.equal(h.Memory.enclave.colonies[c.home].campaignReserve,0);
  }
});
test('fresh safe mode cancels pressure before another attack and stale vision cannot spend',()=>{
  const {h,home,remote,c,tick}=setup();
  delete h.Game.rooms[c.room];h.Game.time++;
  // A creep in an invisible room is impossible. The observer and escort are back at home.
  h.Game.creeps.guard.room=home.room;h.Game.creeps.claim.room=home.room;
  tick();assert.equal(c.pressure.reason,'PRESSURE_RECON');assert.equal(c.pressure.attempts,0);
  assert.equal(h.load('operations.pressure').request(h.load('colony.snapshot').create(home.room),h.Memory.enclave),null);
  h.Game.rooms[c.room]=remote.room;remote.controller.safeMode=50;h.Game.time++;tick();
  assert.equal(c.phase,'pressureStopped');assert.equal(c.pressure.attempts,0);
});
