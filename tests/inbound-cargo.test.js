'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {harness,position,store}=require('./harness');

function fixture(){
  const h=harness(), {room,spawn,objects}=h.addRoom('W5N1',{level:4});
  h.load('core.memory').initialize();
  const structures=objects[h.constants.FIND_STRUCTURES];
  const bank=room.storage={id:'bank',my:true,structureType:'storage',pos:position(20,24),store:store(5000,10000)};
  structures.push(bank);
  const carrier=(name,energy=0)=>{
    const c=h.addWorker(room,name,energy);
    c.pos=position(20,25);
    Object.assign(c.memory,{role:'hauler',sourceId:objects[h.constants.FIND_SOURCES][0].id});
    c.actionResults.transfer=-9;
    return c;
  };
  const tick=(...crew)=>{
    h.Game.time++;h.reset();
    const mem=h.Memory.enclave, snap=h.load('colony.snapshot');
    snap.begin();
    const colony=snap.create(room), map=new Map(),work={assignments:h.load('core.assignments').create(mem)};
    h.load('movement.local').move=()=>0;
    for(const c of crew){
      c.calls=[];
      h.load('economy.hauler').run(c,colony,mem.block,map,work);
      work.assignments.end(c.name,'PREEMPTED');
    }
    work.assignments.finish();
    return map;
  };
  return {h,room,spawn,structures,bank,carrier,tick};
}

for(const ownerFirst of [false,true])for(const remaining of [50,20]){
  test('storage fills only the gap after a reset, owner first='+ownerFirst+', cargo='+remaining,()=>{
    const {spawn,carrier,tick}=fixture();
    const owner=carrier('loaded',50),other=carrier('empty');
    spawn.store.energy=250;
    assert.equal(tick(owner).get(spawn.id),50);
    owner.store.energy=remaining;
    const map=ownerFirst?tick(owner,other):tick(other,owner);
    assert.equal(other.calls.find(a=>a.action==='withdraw')?.amount||0,50-remaining);
    assert.equal(map.get(spawn.id),remaining);
    assert.equal(map.get('pickup:bank')||0,50-remaining);
  });
}

test('dead owner, full target and a partially settled transfer release capacity exactly once',()=>{
  const {h,spawn,carrier,tick}=fixture();
  const a=carrier('a',50),b=carrier('b',50);
  spawn.store.energy=250;
  tick(a);
  delete h.Game.creeps.a;
  assert.equal(tick(b).get(spawn.id),50);
  assert.equal(h.Memory.enclave.assignments.reasons.DEATH,1);
  spawn.store.energy=300;
  assert.equal(tick(b).has(spawn.id),false);
  assert.equal(h.Memory.enclave.assignments.jobs['@b'].target,'bank');
  spawn.store.energy=250;
  b.pos=position(24,25);b.actionResults.transfer=0;
  const empty=carrier('empty');
  assert.equal(tick(b,empty).get(spawn.id),50);
  assert.equal(empty.calls.filter(a=>a.action==='withdraw').length,0);
  // Only 30 arrived. The next tick's observed deficit owns the remaining 20.
  spawn.store.energy=280;
  assert.equal(tick(empty).get('pickup:bank'),20);
  assert.equal(h.Memory.enclave.assignments.reasons.DEATH,1);
});

test('worker ranking uses travel, consumption and earlier incoming loads',()=>{
  const {h,room,carrier,tick}=fixture();
  const slow=h.addWorker(room,'a-slow',5),fast=h.addWorker(room,'z-fast',6);
  slow.pos=position(16,25);fast.pos=position(24,25);
  fast.body.push({type:'work',hits:100},{type:'work',hits:100});
  const a=carrier('a',50),b=carrier('b',50);
  tick(a,b);
  assert.equal(a.calls[0].target,fast);
  assert.equal(b.calls[0].target,slow);
});

test('unclaimed equal requests prefer a short journey regardless of structure order',()=>{
  const {structures,carrier,tick}=fixture();
  const c=carrier('local',50);
  const ext=(id,x)=>({id,my:true,structureType:'extension',pos:position(x,25),store:store(0)});
  structures.push(ext('distant',45),ext('near',21));
  c.actionResults.transfer=0;
  assert.equal(tick(c).get('near'),50);
});

test('an urgent tower and then idle spawn recovery preempt ordinary travel',()=>{
  const {h,room,spawn,carrier,tick,structures}=fixture();
  const c=carrier('c',50);
  assert.equal(tick(c).get('bank'),50);
  const t={id:'tower',my:true,structureType:'tower',pos:position(23,25),store:store(0,1000)};
  structures.push(t);
  const find=room.find;
  room.find=k=>k===h.constants.FIND_HOSTILE_CREEPS?[{}]:find(k);
  spawn.store.energy=room.energyAvailable=100;
  assert.equal(tick(c).get(t.id),50);
  t.store.energy=100;
  assert.equal(tick(c).get(spawn.id),50);
});

test('multiple carriers use the same request snapshot and reevaluate coverage',()=>{
  const {h,room,carrier,tick}=fixture(),worker=h.addWorker(room,'consumer');
  worker.store=store(0,150);
  worker.body.push({type:'work',hits:100},{type:'work',hits:100});
  let reads=0;
  const free=worker.store.getFreeCapacity;
  worker.store.getFreeCapacity=()=>{reads++;return free.call(worker.store)};
  const a=carrier('a',50),b=carrier('b',50);
  assert.equal(tick(a,b).get(worker.id),90);
  assert.equal(reads,1);
  assert.equal(b.calls[0].amount,40);
  // An independent transfer raises the buffer above the low watermark.
  worker.store.energy=70;
  assert.equal(tick(b,a).has(worker.id),false);
});

test('an inactive extension never triggers a storage withdrawal',()=>{
  const {structures,carrier,tick}=fixture();
  structures.push({id:'inactive',my:true,structureType:'extension',pos:position(24,25),
    store:store(0),isActive:()=>false});
  assert.equal(tick(carrier('empty')).has('pickup:bank'),false);
});

for(const emptyLedger of [false,true])for(const ownerFirst of [false,true]){
  test('first traveling delivery survives main loop reset, empty ledger='+emptyLedger+', owner first='+ownerFirst,()=>{
    const {h,room,spawn,carrier}=fixture();
    if(emptyLedger)h.Memory.enclave.assignments={jobs:{},reasons:{},acquired:0};
    const owner=carrier('m',50);
    spawn.store.energy=room.energyAvailable=250;
    // Exercise lazy creation in main without injecting a coordinator.
    h.tick();
    const trip=()=>h.Memory.enclave.assignments?.jobs['@'+owner.name];
    assert.equal(trip()?.type,'DELIVER');
    assert.equal(trip().target,spawn.id);
    assert.equal(trip().amount,50);
    h.Game.time++;h.reset();
    const empty=carrier(ownerFirst?'z':'a');
    h.tick();
    assert.equal(empty.memory.task,'WAIT_MINER_OUTPUT');
    assert.equal(empty.calls.some(c=>c.action==='withdraw'),false);
    assert.equal(trip()?.amount,50);
    assert.deepEqual(Object.keys(h.Memory.enclave.alerts),[]);
  });
}
