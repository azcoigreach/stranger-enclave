'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {harness} = require('./harness');

function fixture() {
  const h = harness();
  h.addRoom();
  h.load('core.memory').initialize();
  h.Game.shard = {name:'test'};
  h.Game.gcl = {level:24};
  h.Game.cpu.limit = 260;
  function tick(t, value, owned=17, creeps=230) {
    h.Game.time = t;
    h.Game.cpu.getUsed = () => value;
    const m = h.Memory.enclave, cpu = h.load('core.cpu');
    cpu.begin(m, owned);
    cpu.finish(m, creeps);
    return m.cpu;
  }
  return {h,tick};
}

test('final readings survive a VM reset and outlive the rolling samples without changing accounting', () => {
  const {h,tick} = fixture(), values=[];
  let cpu;
  for(let t=1;t<=1500;t++){
    if(t===753) h.reset();
    const m=h.Memory.enclave;
    m.pixels={lastGenerated:t===1?1:1000,generated:t<1000?10:11};
    const value=(t*193%351)+0.125;
    values.push(value);
    h.Game.cpu.bucket=t===510?9800:10000;
    cpu=tick(t,value,17,t===1500?242:240);
    if(t<1500) assert.ok(cpu.history.current.top.length<=76);
  }
  const w=cpu.history.completed[0];
  assert.equal(w.version,h.load('version'));
  assert.deepEqual([w.from,w.to,w.ticks,w.shard,w.gcl,w.rooms,w.target,w.limit],[1,1500,1500,'test',24,17,190,260]);
  assert.equal(w.mean,values.reduce((a,b)=>a+b,0)/1500);
  assert.equal(w.p95,values.sort((a,b)=>a-b)[1424]);
  assert.equal(w.peak,values.at(-1));
  assert.equal(w.overTarget,values.filter(x=>x>190).length);
  assert.equal(w.overLimit,values.filter(x=>x>260).length);
  assert.deepEqual([w.bucketStart,w.bucketMin,w.bucketEnd,w.pixels,w.creepsStart,w.creepsEnd],[10000,9800,10000,2,240,242]);
  assert.equal(w.perRoom,w.mean/17);
  assert.equal(w.targetPercent,100*w.mean/190);
  assert.equal(w.limitPercent,100*w.mean/260);
  assert.equal(w.point,'afterVisuals');
  assert.equal(w.top,undefined);
  assert.equal(cpu.profile,undefined);
  assert.equal(h.Memory.enclave.observation,undefined);
  assert.equal(h.Memory.enclave.samples.length,0);
  assert.equal(cpu.history.current,undefined);
});

test('gaps, builds and budget changes split windows even when the target is capped',()=>{
  const {h,tick}=fixture();
  h.Game.cpu.limit=100;
  tick(4,24);
  tick(6,50);
  tick(7,52,18);
  h.Game.cpu.limit=110;
  const cpu=tick(8,42,18);
  cpu.history.current.version='older';
  h.reset();
  const log=tick(9,3,18).history;
  assert.deepEqual(Array.from(log.partial,w=>[w.from,w.to,w.reason,w.p95]),[
    [4,4,'gap',24],[6,6,'rooms',50],[7,7,'limit',52],[8,8,'version',42]]);
  assert.equal(log.current.from,9);
  assert.equal(log.completed.length,0);
});

test('history stays bounded over multiple nights, including repeated splits',()=>{
  const {tick}=fixture();
  let t=0, cpu;
  for(;t<1500*14;)cpu=tick(++t,150);
  assert.equal(cpu.history.completed.length,12);
  assert.equal(cpu.history.completed[0].from,3001);
  for(let i=0;i<14;i++)cpu=tick(t+=2,1);
  assert.equal(cpu.history.partial.length,4);
  assert.ok(JSON.stringify(cpu.history).length<16000);
});

test('completed profiles survive scope changes and interrupted requests, never span a build',()=>{
  const {h,tick}=fixture(),m=h.Memory.enclave;
  m.profileTicks=2;
  m.profileRoom='W1N1';
  tick(1,10);
  h.reset();
  const p=tick(2,20).profile;
  assert.equal(p.version,h.load('version'));
  assert.equal(p.complete,true);
  assert.equal(p.total,30);
  h.Memory.enclave.profileRoom='W2N1';
  h.Memory.enclave.profileTicks=3;
  const second=tick(3,7);
  assert.equal(second.previousProfile,p);
  second.profile.version='old';
  h.reset();
  tick(4,8);
  const final=tick(5,9);
  assert.deepEqual([final.profile.from,final.profile.to,final.profile.actorRoom,final.profile.total],[4,5,'W2N1',17]);
  assert.equal(final.previousProfile.actorRoom,'W1N1');
  assert.equal(final.previousProfile.total,30);
  assert.equal(h.Memory.enclave.profileTicks,0);
});

test('unfinished profile ticks cannot be counted as measured after a reset',()=>{
  const {h,tick}=fixture(), m=h.Memory.enclave;
  m.profileTicks=3;
  h.load('core.cpu').begin(m,17);
  h.reset();
  tick(2,5);
  const p=tick(3,10).profile;
  assert.deepEqual([p.complete,p.from,p.ticks,p.total],[true,2,2,15]);
});

test('main loop reuses the last reading and the pre-spawn roster without profiling',()=>{
  const h=harness(),{room}=h.addRoom();
  h.addWorker(room,'local');
  h.addRoom('W6N1').controller.my=false;
  let reads=0;
  h.Game.cpu.getUsed=()=>++reads;
  h.tick();
  const m=h.Memory.enclave, w=m.cpu.history.current;
  assert.deepEqual([w.rooms,w.creepsStart,w.sum,w.profiled],[1,1,reads,0]);
  assert.equal(w.sum,m.samples.at(-1).cpu);
  assert.ok(w.sum>m.observation.current.ordinary.cpu+m.observation.current.regional.cpu);
  assert.equal(m.profileTicks,undefined);
});

test('a spawn visible during the tick changes only the ending roster',()=>{
  const h=harness(), {room,spawn}=h.addRoom();
  spawn.spawnCreep=(_body,name,opts)=>{
    if(!opts?.dryRun) h.addWorker(room,name).spawning=true;
    return 0;
  };
  h.tick();
  const w=h.Memory.enclave.cpu.history.current;
  assert.equal(Object.keys(h.Game.creeps).length,1);
  assert.deepEqual([w.creepsStart,w.creepsEnd],[0,1]);
});
