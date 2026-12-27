'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {world,enemy,defender}=require('./defense-fixture');
const {harness,position}=require('./harness');

test('bounded actor rankings survive resets, expiry and reversed processing order',()=>{
  function run(reverse){
    const h=harness(),{room}=h.addRoom(),m=h.load('core.memory').initialize();
    const cap=h.load('core.config').actorLimit;
    const actors=Array.from({length:100},(_,i)=>h.addWorker(room,'a'+i));
    if(reverse)actors.reverse();
    m.profileTicks=2;
    let used=0;
    h.Game.cpu.getUsed=()=>used;
    for(let t=1;t<=3;t++){
      h.Game.time=t;h.reset();
      const mem=h.Memory.enclave,cpu=h.load('core.cpu');
      used=0;cpu.begin(mem,1);
      for(const c of actors)cpu.measure('worker:'+c.name,()=>{
        used++;
        cpu.probe('tiles','test',()=>{used+=2;return {ops:9,incomplete:true};},()=>c.name);
      },true);
      cpu.finish(mem);
      if(t===2){
        assert.equal(mem.cpu.profile.rooms[room.name].workers,200);
        assert.equal(mem.cpu.profile.rooms[room.name].tiles,400);
        assert.equal(mem.cpu.profile.total,600);
        assert.equal(mem.cpu.profile.unattributed,0);
      }
    }
    const p=h.Memory.enclave.cpu.profile;
    assert.equal(p.to,2);
    assert.equal(p.actors.length,cap);
    assert.ok(p.truncated);
    assert.ok(JSON.stringify(p.actors).length<12000);
    assert.ok(p.actors.every(a=>a.calls===2&&a.repeated===1&&a.ops===18&&a.cpu===4));
    return JSON.stringify(p.actors);
  }
  assert.equal(run(false),run(true));
});

test('stuck guard retries are distinguished from a changed destination and movement',()=>{
  const w=world(),{h,home,remote}=w;w.observe();
  const c=defender(w,['move','ranged_attack'],'guard',home);
  c.memory.role='spawnGuard';
  const m=h.Memory.enclave,cpu=h.load('core.cpu');
  m.profileTicks=1;cpu.begin(m,1);
  let n=0;
  h.context.PathFinder.search=()=>({incomplete:++n<4,path:[c.pos],ops:25});
  cpu.measure('spawn-guard:'+c.name,()=>{
    for(const x of [12,12,13,13])h.load('defense.movement').move(c,position(x,10,remote.room.name),1,m,true);
  },true);
  cpu.finish(m);
  const rows=cpu.report().profile.actors;
  const a=rows.find(r=>r.kind==='tiles');
  assert.deepEqual([a.actor,a.role,a.room,a.calls,a.ops,a.incomplete,a.repeated],['guard','spawnGuard',home.room.name,4,100,3,1]);
  assert.equal(rows.find(r=>r.kind==='intent').calls,1);
  const saved=JSON.stringify(m.cpu);
  cpu.report();cpu.report();
  assert.equal(JSON.stringify(m.cpu),saved);
});

test('route cache hits and raid planning stay separate from actual defender movement',()=>{
  const w=world(),{h,home,remote}=w;
  const c=defender(w,[...Array(12).fill('move'),...Array(6).fill('ranged_attack')],'responder');
  enemy(w,remote);
  w.observe();
  const m=h.Memory.enclave,cpu=h.load('core.cpu');
  m.profileTicks=1;cpu.begin(m,1);
  cpu.measure('defense-dispatch',()=>w.update(),true);
  const routes=h.load('territory.routes');
  cpu.measure('defender:responder',()=>{
    for(let i=0;i<2;i++)routes.find(home.room.name,remote.room.name,m,home.room.name,'tester','guard');
    h.load('defense.movement').move(c,position(20,20,remote.room.name),3,m,true);
  },true);
  cpu.finish(m);
  const rows=cpu.report().profile.actors;
  assert.ok(rows.some(a=>a.kind==='tiles'&&a.caller==='defense-dispatch/defense.path'&&a.actor===c.name));
  assert.ok(rows.some(a=>a.actor===c.name&&a.kind==='intent'));
  assert.ok(rows.some(a=>a.actor===c.name&&a.kind==='routes'&&a.calls===1&&a.hits===1));
});

test('an inactive probe bypasses callbacks and never builds actor history',()=>{
  const h=harness();h.addRoom();
  const m=h.load('core.memory').initialize(),cpu=h.load('core.cpu');
  h.Game.cpu.getUsed=()=>{throw Error('unexpected timer');};
  cpu.begin(m,1);
  assert.equal(cpu.probe('tiles','unused',()=>42,()=>assert.fail()),42);
  cpu.hit('reach','unused');
  assert.equal(m.cpu.profile,undefined);
});

test('room selection applies before ranking and leaves the whole-shard ledger intact',()=>{
  const h=harness(),a=h.addRoom('E41S16'),b=h.addRoom('E41S17');
  const cpu=h.load('core.cpu'),m=h.load('core.memory').initialize();
  let used=0;
  h.Game.cpu.getUsed=()=>used;
  m.profileRoom=b.room.name;
  m.profileTicks=1;
  cpu.begin(m,2);
  for(const r of [a,b]){
    const c=h.addWorker(r.room,r.room.name+'-worker');
    cpu.measure('worker:'+c.name,()=>{
      cpu.probe('tiles','path',()=>{used+=r===a?30:1;return {incomplete:false};});
      cpu.hit('reach','proof');
    },true);
  }
  cpu.finish(m);
  const p=cpu.report().profile;
  assert.equal(p.rooms[a.room.name].tiles,30);
  assert.equal(p.actors.length,2);
  assert.ok(p.actors.every(row=>row.room===b.room.name));
  assert.equal(p.total,31);
});
