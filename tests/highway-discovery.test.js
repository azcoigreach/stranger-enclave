'use strict';
const {harness,position}=require('./harness');
const test=require('node:test'),assert=require('node:assert/strict');

function setup(home='E49S19'){
  const h=harness(),a=h.addRoom(home,{level:8}),m=h.load('core.memory').initialize();
  const calls=[];
  const observer=id=>a.objects[h.constants.FIND_STRUCTURES].push({my:true,id,structureType:'observer',
    pos:position(13,15,home),isActive:()=>true,observeRoom:n=>{calls.push([id,n]);return 0;}});
  const see=n=>{
    const b=h.addRoom(n);delete h.Game.spawns[b.spawn.name];delete b.room.controller;
    b.objects[h.constants.FIND_STRUCTURES]=[];
    return b;
  };
  m.colonies[home]={};
  return {h,a,m,calls,observer,see};
}

test('observers coordinate distinct targets, respect leases, and require actual next tick vision',()=>{
  const {h,a,m,calls,observer,see}=setup();
  const o=h.load('operations.observer');
  observer('b');observer('a');
  const first='E50S20',second='E40S10';
  o.request(m,second,'keeper');o.request(m,first,'campaign');o.request(m,first,'keeper');
  o.run(m,[h.load('colony.snapshot').create(a.room)]);
  assert.deepEqual(calls,[['a',first],['b',second]]);
  assert.equal(m.intel[first],undefined);
  const c=h.addWorker(a.room,'survey');c.memory.role='scout';
  assert.equal(h.load('operations.survey').claim(c,m,first,'routine'),false);
  h.reset();h.Game.time++;
  const next=h.Memory.enclave;
  h.load('territory.intel').observe(see(first).room,next);
  h.load('operations.observer').run(next,[]);
  assert.equal(next.intel[first].vision,'observer');
  assert.equal(next.intel[second],undefined);
  assert.ok(next.survey.observerRetry[second]>h.Game.time);
  assert.equal(h.load('operations.survey').claim(c,next,second,'routine'),true);
});

test('a scout lease and out-of-block requests cannot consume the same observer',()=>{
  const {h,a,m,calls,observer}=setup();
  observer('x');
  const c=h.addWorker(a.room,'sc');c.memory.role='scout';
  const lease='E49S18';
  assert.ok(h.load('operations.survey').claim(c,m,lease,'routine'));
  const o=h.load('operations.observer');
  o.request(m,lease,'campaign');o.request(m,'E51S20','keeper');
  o.run(m,[h.load('colony.snapshot').create(a.room)]);
  assert.equal(calls.length,1);
  assert.notEqual(calls[0][1],lease);
  assert.ok(h.load('territory.policy').operational(calls[0][1],m.block));
});

for(const [home,ring] of [['E49S19','E50S19'],['W1N1','W0N1']]){
  test('sightings expire and never dispatch an expedition from '+home,()=>{
    const {h,m,a,see}=setup(home),b=see(ring),spot=position(20,20,ring);
    h.context.FIND_DEPOSITS=200;
    b.objects[200]=[{id:'ore',pos:spot,depositType:'metal',ticksToDecay:90,lastCooldown:12,cooldown:3}];
    b.objects[h.constants.FIND_STRUCTURES]=[
      {id:'gate',structureType:'portal',pos:spot,destination:{room:'W9S8',shard:'shard2'}},
      {id:'bank',structureType:'powerBank',pos:spot,hits:900,power:2000,ticksToDecay:30}];
    h.load('territory.intel').observe(b.room,m);
    const api=h.load('territory.highway'),read=()=>api.read(m.intel[ring]);
    assert.equal(read().deposits[0].lastCooldown,12);
    assert.equal(read().portals[0].destination.shard,'shard2');
    assert.equal(read().banks[0].hits,900);
    h.Game.time+=30;assert.equal(read().banks.length,0);
    assert.equal(read().age,30);
    assert.equal(a.spawn.calls.length,0);assert.equal(m.colonies[ring],undefined);
    h.Game.time+=60;assert.equal(read().deposits.length,0);
    b.objects[200]=[];b.objects[h.constants.FIND_STRUCTURES]=[];
    h.load('territory.intel').observe(b.room,m);
    assert.equal(read().portals.length,0);
  });
}

test('permits bind the role, objective, corridor, expiry and safe return without affecting through traffic',()=>{
  const {h,m,a,see}=setup(),home=a.room.name,ring='E50S19',goal='E50S20';
  h.context.FIND_DEPOSITS=200;
  const links={[home]:{3:ring},[ring]:{7:home,5:goal},[goal]:{1:ring}};
  h.Game.map.describeExits=n=>links[n];
  const b=see(goal);
  b.objects[200]=[{id:'d',pos:position(20,20,goal),depositType:'metal',ticksToDecay:1500,lastCooldown:0,cooldown:0}];
  for(const r of [a,see(ring),b])h.load('territory.intel').observe(r.room,m);
  const p={home,objective:goal,id:'d',roles:['depositMiner'],corridor:[home,ring,goal],expires:100,maxHops:2};
  const api=h.load('territory.highway');
  const check=(permit=p,role='depositMiner',from=home,returning=false)=>api.validate(m,permit,role,from,returning);
  assert.equal(check(),'AUTHORIZED');
  assert.equal(check(p,'claimer'),'INVALID_PERMIT');
  assert.equal(check({...p,roles:['claimer']},'claimer'),'INVALID_PERMIT');
  assert.equal(check({...p,id:'unknown'}),'NO_SIGHTING');
  assert.equal(check({...p,maxHops:1}),'INVALID_PERMIT');
  delete links[goal][1];assert.equal(check(),'UNSAFE_RETURN');
  links[goal][1]=ring;h.Game.time=100;
  assert.equal(check(),'EXPIRED');
  assert.equal(check(p,'depositMiner',goal,true),'RETURN_ONLY');
  m.intel[ring].unsafeUntil=500;
  assert.equal(check(p,'depositMiner',goal,true),'UNSAFE_RETURN');
  assert.equal(h.load('territory.routes').transit(ring,m),true);
});

test('only fresh two-way routes supply safe staging, with a retreat for each step',()=>{
  const {h,m,a,see}=setup(),home=a.room.name,ring='E50S19',goal='E50S20';
  const links={[home]:{3:ring},[ring]:{7:home,5:goal},[goal]:{1:ring}};
  h.Game.map.describeExits=n=>links[n];
  for(const r of [a,see(ring),see(goal)])h.load('territory.intel').observe(r.room,m);
  const routes=()=>h.load('territory.highway').corridors(m,[home])[goal];
  assert.equal(routes().stage,ring);
  assert.deepEqual(Array.from(routes().returnPath),[goal,ring,home]);
  delete links[goal][1];assert.equal(routes(),undefined);
  links[goal][1]=ring;h.Game.time+=501;
  assert.equal(routes(),undefined);
});

test('a tower-only approach is explained even when an older danger timer has expired',()=>{
  const {h,a,m,see}=setup(),before=a.room.name,via='E49S18',target='E49S17';
  h.Game.time=2000;
  const links={[before]:{1:via},[via]:{5:before,1:target},[target]:{5:via}};
  h.Game.map.describeExits=n=>links[n];
  const b=see(via);
  b.objects[h.constants.FIND_STRUCTURES]=[{structureType:'tower',pos:position(8,9,via),store:{energy:100}}];
  h.load('territory.intel').observe(b.room,m);
  delete h.Game.rooms[via];
  const row=h.load('reporting.survey').report().rooms.find(r=>r.name===target);
  assert.equal(row.reason,'NO_SAFE_ROUTE');
  assert.equal(row.approaches[0].restriction,'TOWER');
  assert.equal(row.approaches[0].observed,2000);
  assert.equal(row.approaches[0].probeAfter,3500);
  assert.equal(row.age,null);
});
