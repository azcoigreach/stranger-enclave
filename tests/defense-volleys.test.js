'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {cases,encounter}=require('./fixtures/defense-volleys');
const {defender}=require('./defense-fixture');
const {position}=require('./harness');

for(const spec of cases)test('engine volley trace: '+spec.name,()=>{
  const {h,target,volley}=encounter(spec);
  for(const [tick,hits] of spec.trace.entries()){
    const {p,focus,fired}=volley();
    const eta=Math.max(0,(spec.eta||0)-tick);
    const mobile=(spec.mobile||0)*10;
    const fire=spec.ranges.map(d=>600-30*(d-5));
    const left=spec.trace.length-tick;
    assert.equal(focus.fire,fire.reduce((n,power)=>n+power,0));
    assert.equal(focus.heal,(spec.heals||0)*12+p.heal);
    assert.equal(h.load('defense.focus').finish(focus,p,eta,mobile),left,'remaining combat ticks');
    if(!mobile)assert.equal(focus.kill,left);
    const count=left===1?spec.shots??fire.length:fire.length;
    assert.equal(fired.length,count,'shots before lethal cutoff');
    assert.ok(fired.every(i=>i.target===target.id));
    const power=fire.slice(0,count).reduce((n,v)=>n+v,eta?0:mobile);
    assert.equal(Math.max(0,h.load('defense.focus').afterVolley(p,p.hits,power,focus.heal)),hits);
    if(hits!==target.hits){
      target.hits=hits;
      for(const [i,part] of target.body.entries())part.hits=Math.max(0,Math.min(100,hits-100*(target.body.length-i-1)));
    }
    h.Game.time++;
    if(!tick)h.reset();
  }
});

test('regional dispatch combines the last 150 tower damage with 10 raw mobile damage',()=>{
  const {h,w,target,towers}=encounter(cases.find(c=>c.name==='tower and mobile'));
  const archer=defender(w,['move','ranged_attack']);
  archer.pos=position(20,22,w.home.room.name);
  towers[0].store.energy=10;
  w.update();
  const s=h.Memory.enclave.defense.rooms[w.home.room.name];
  assert.equal(s.focus.kill,null);
  assert.equal(s.reason,'COMBINED_COVER');
  assert.deepEqual([...s.assigned],[archer.name]);
  assert.equal(s.request,undefined);
  h.load('defense.roles').run(archer,h.Memory.enclave);
  assert.ok(archer.calls.some(i=>i.action==='rangedAttack'&&i.target===target));
});

test('rejected tower attacks never count toward the cutoff',()=>{
  const {towers,volley}=encounter(cases.find(c=>c.name==='exact partial'));
  towers[0].attack=()=>-6;
  assert.deepEqual(volley().fired.map(i=>i.id),['tower1']);
});

test('finite tower fire and a late reinforcement cannot ignore restored TOUGH',()=>{
  const {h,volley}=encounter(cases.find(c=>c.name==='restored armor'));
  const {p,focus}=volley();
  const model=h.load('defense.focus');
  // A dry tower receives two shots next tick. The medic restores 12 TOUGH
  // while it waits. A single funded shot would leave the target alive.
  const tower={energy:0,incoming:10,damage:150,shots:0,life:20};
  focus.towers=[tower];
  assert.equal(model.finish(focus,p,0,0),Infinity);
  tower.incoming=20;
  assert.equal(model.finish(focus,p,0,0),3);
  tower.incoming=10;
  assert.equal(model.finish(focus,p,1,10),2);
  assert.equal(model.finish(focus,p,2,10),Infinity);
});

test('the force estimate uses actual loss through a defender’s remaining TOUGH',()=>{
  const {h,w}=encounter({body:['ranged_attack'],ranges:[]});
  const profile=h.load('defense.threat').profile;
  const guard=defender(w,['tough','move','move','ranged_attack']);
  const foe=profile(w.home.objects[h.constants.FIND_HOSTILE_CREEPS][0]);
  const wins=()=>h.load('defense.force').wins({heal:0,towers:[]},foe,[foe],[{profile:profile(guard),eta:0}]);
  assert.equal(wins(),false); // 10 hits per tick for ten ticks crosses the 80% floor.
  guard.body[0].boost='XGHO2';
  assert.equal(wins(),true); // Only 30 hits lost in ten ticks.
  guard.body[0].hits=45;guard.hits=345;
  assert.equal(wins(),false); // 315 remaining is below the same floor.
});

test('a killed healer cannot keep healing the next tower target',()=>{
  const {h,w,target,towers}=encounter({body:['move','move','attack'],ranges:[20],heals:1});
  const medic=w.home.objects[h.constants.FIND_HOSTILE_CREEPS][1];
  // One shot kills the healer. Two more deal exactly 300 to its patient.
  towers[0].store.energy=30;
  w.observe();
  const colony=h.load('colony.snapshot').create(w.home.room);
  const foes=h.Memory.enclave.intel[w.home.room.name].hostiles;
  const result=h.load('defense.focus').assess(colony,foes);
  assert.equal(result.ranked[0].p.id,medic.id);
  assert.equal(result.ranked[1].p.id,target.id);
  assert.equal(result.holds,true);
});

test('effective hits count each live part once, while attack power stays raw',()=>{
  for(const [type,ratio] of [['tough',1],['GO',0.7],['GHO2',0.5],['XGHO2',0.3]]){
    const {volley}=encounter({body:[type,'move','attack'],first:42,ranges:[20]});
    const {p,focus}=volley();
    assert.equal(p.effectiveHits,42/ratio+200);
    assert.equal(p.reduction,ratio);
    assert.equal(focus.fire,150);
  }
});

test('a slow local intercept cannot displace a faster funded medic kill',()=>{
  const {w,h,towers}=encounter({body:[...Array(19).fill('move'),'ranged_attack'],ranges:[20],heals:10});
  const [raider,medic]=w.home.objects[h.constants.FIND_HOSTILE_CREEPS];
  // The raider threatens the spawn. The local archer adds just 10 per tick,
  // too little to finish before the exposed medic loses its HEAL parts.
  w.home.spawn.pos=position(21,21,w.home.room.name);
  const archer=defender(w,['move','move','ranged_attack','heal']);
  archer.pos=position(20,22,w.home.room.name);
  towers[0].store.energy=500;
  w.update();
  const s=h.Memory.enclave.defense.rooms[w.home.room.name];
  assert.ok(w.home.spawn.pos.inRangeTo(raider,3));
  assert.equal(s.focus.id,medic.id);
  assert.equal(s.mode,'tower');
  assert.equal(s.assigned.length,0);
  assert.equal(s.request,undefined);
  assert.equal(archer.memory.defenseRoom,undefined);
});
