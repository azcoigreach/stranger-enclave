'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {world,defender}=require('./defense-fixture');
const {position}=require('./harness');
function store(values,cap){
  const s={...values};
  Object.defineProperties(s,{getFreeCapacity:{value:()=>cap-Object.values(s).reduce((a,b)=>a+b,0)},
    getUsedCapacity:{value:t=>t?s[t]||0:Object.values(s).reduce((a,b)=>a+b,0)}});
  return s;
}
function setup(){
  const w=world(),{h,home,remote}=w,m=h.Memory.enclave;w.observe();
  const guard=defender(w,['ranged_attack','move'],'guard',remote);
  guard.pos=position(11,12,remote.room.name);
  home.room.storage.isActive=()=>true;home.room.storage.store=store({energy:1000},2000);
  const actors={};for(const name of ['a','b']){
    const b=h.addWorker(remote.room,name);b.memory.role='salvageHauler';b.store=store({energy:0},200);
    b.pos={...position(10,10,remote.room.name),isNearTo:()=>true};b.withdraw=()=>0;b.transfer=()=>0;actors[name]={previous:0};
  }
  const s={phase:'collect',cost:800,limit:800,losses:0,actors,picked:{},delivered:{},lost:{},resume:'recovery'};
  m.campaign={home:home.room.name,room:remote.room.name,phase:'salvaging',logisticsPending:true,members:[guard.name],lossLimit:1,salvage:s};
  const ruin={id:'pile',pos:position(11,10,remote.room.name),store:store({energy:300},500),ticksToDecay:500};
  remote.objects[h.constants.FIND_RUINS]=[ruin];
  const tick=()=>h.load('operations.salvage').update(h.Memory.enclave);
  return {...w,m,s,ruin,tick};
}
test('two haulers split available cargo and destination space; confirmed deposits survive reset exactly once',()=>{
  const {h,home,remote,s,ruin,tick,reset}=setup();tick();
  assert.deepEqual([s.actors.a.reserved,s.actors.b.reserved],[200,100]);
  h.Game.time++;ruin.store.energy=0;
  h.Game.creeps.a.store.energy=150;h.Game.creeps.b.store.energy=100;tick();assert.equal(s.picked.energy,250);
  reset();h.Game.time++;remote.objects[h.constants.FIND_RUINS]=[];
  const events=['a','b'].map((id,i)=>({event:h.constants.EVENT_TRANSFER,objectId:id,data:{targetId:'storage',resourceType:'energy',amount:i?100:150}}));
  home.room.getEventLog=()=>events;
  for(const b of [h.Game.creeps.a,h.Game.creeps.b]){b.room=home.room;b.store.energy=0;}
  tick();tick();const saved=h.Memory.enclave.campaign.salvage;
  assert.equal(saved.delivered.energy,250);assert.equal(saved.picked.energy,250);
});
test('short decay, a full sink, missing escort and renewed combat prevent pickup',()=>{
  for(const cause of ['decay','full','escort','combat','gone']){
    const {h,home,remote,ruin,s,m,tick}=setup();
    if(cause==='decay')ruin.ticksToDecay=5;
    if(cause==='full')home.room.storage.store=store({energy:100},100);
    if(cause==='escort')delete h.Game.creeps.guard;
    if(cause==='combat')m.intel[remote.room.name].hostiles=[{id:'new'}];
    if(cause==='gone')remote.objects[h.constants.FIND_RUINS]=[];
    tick();assert.equal(s.actors.a.intentTick,undefined,cause);assert.equal(s.actors.b.pickup,undefined,cause);
  }
});
test('loaded haulers reserve a different owned store when home is full',()=>{
  const {h,home,s,tick,observe}=setup();
  home.room.storage.store=store({energy:10},10);const alternate=h.addRoom('W6N1',{level:8});
  alternate.room.storage={my:true,id:'other-store',pos:position(25,25,alternate.room.name),store:store({},500),isActive:()=>true};
  h.Game.creeps.a.store.energy=70;delete h.Game.creeps.guard;observe();tick();assert.equal(s.actors.a.sink,'other-store');
});
test('a carrier standing in the gate can finish approaching the cache it will carry home',()=>{
  const {h,remote,s,tick}=setup(),a=h.Game.creeps.a;
  a.pos=position(8,10,remote.room.name);a.pos.isNearTo=()=>false;
  remote.objects[h.constants.FIND_CREEPS]=[a];
  h.context.PathFinder.search=(origin,goal,opts)=>{
    const grid=opts.roomCallback(remote.room.name);
    const blocked=origin.x===11&&grid.get(8,10)===255;
    return {incomplete:blocked,path:[goal.pos],cost:5};
  };
  tick();assert.equal(s.actors.a.pickup,'pile');
});
