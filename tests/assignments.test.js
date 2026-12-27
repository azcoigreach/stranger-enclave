'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {harness, position, store} = require('./harness');

function setup() {
  const h = harness();
  const {room, objects} = h.addRoom();
  const a = h.addWorker(room, 'a'), b = h.addWorker(room, 'b');
  const bin = (id, energy=50, x=14) => ({id, pos:position(x,25), store:store(energy,200), structureType:'container'});
  const source = bin('bin');
  const structures = objects[h.constants.FIND_STRUCTURES];
  structures.push(source);
  h.Game.getObjectById = id => structures.find(o=>o.id===id) || null;
  a.actionResults.withdraw = b.actionResults.withdraw = -9;
  function next(reset=false) {
    if (reset) h.reset(); else h.persistMemory();
    h.Game.time++;
    a.calls=[]; b.calls=[];
  }
  return {h,a,b,source,bin,structures,next,objects};
}

test('two workers cannot promise the same stored energy, including during travel',()=>{
  const {h,a,b,source,next}=setup();
  source.store.energy=70;
  h.tick();
  assert.deepEqual([a.calls[0].amount,b.calls[0].amount],[50,20]);
  next(true);
  source.store.energy=52;
  h.tick();
  assert.equal(a.calls[0].amount+b.calls[0].amount,52);
  assert.equal(h.context.assignmentReport().reserved,52);
});

test('stored target survives reload, resolves a fresh object and avoids a new static search',()=>{
  const {h,a,b,source,next,bin,structures}=setup();
  delete h.Game.creeps.b;
  let probes=0;
  const find=a.pos.findPathTo;
  // Mining assignment probes exact slots by x/y. Count only store trips.
  a.pos.findPathTo=(...args)=>{ if(args[1]?.range===1) probes++; return find(...args); };
  h.tick();
  assert.equal(a.calls[0].target,source);
  const first=probes;
  assert.equal(first,1);
  next(true);
  const replacement=bin('bin');
  structures.splice(1,1,replacement,bin('closer',50,23));
  h.tick();
  assert.equal(a.calls[0].target,replacement);
  assert.equal(probes,first);
  assert.equal(h.context.assignmentReport().acquired,1);
  assert.equal(h.context.assignmentReport().active,1);
  assert.equal(b.calls.length,0);
  assert.equal(h.context.assignmentReport().bytes,Buffer.byteLength(JSON.stringify(h.Memory.enclave.assignments)));
});

test('death, target loss and accepted withdrawals each release once, including after reset',()=>{
  const {h,a,b,source,structures,next,bin}=setup();
  h.tick();
  assert.equal(b.calls[0].action,'harvest');
  delete h.Game.creeps.a;
  next(true); h.tick();
  assert.equal(b.calls[0].target,source);
  next(); structures.splice(1,1,bin('other'));
  b.actionResults.withdraw=0;
  h.tick();
  assert.equal(b.calls[0].target.id,'other');
  next(true); structures.pop(); h.tick();
  const report=h.context.assignmentReport();
  assert.deepEqual({...report.reasons},{DEATH:1,TARGET_LOST:1,COMPLETE:1});
  assert.equal(report.active,0);
  assert.equal(report.reserved,0);
  assert.equal(report.acquired,3);
});

test('higher-priority drops preempt travel and resumption uses current supply',()=>{
  const {h,a,b,source,next,objects}=setup();
  h.tick(); next();
  objects[h.constants.FIND_DROPPED_RESOURCES]=[{id:'pile',pos:position(24,24),amount:50,resourceType:'energy'}];
  h.tick();
  assert.deepEqual(a.calls.map(x=>x.action),['pickup']);
  assert.equal(h.context.assignmentReport().reasons.PREEMPTED,1);
  next(true); source.store.energy=0;
  objects[h.constants.FIND_DROPPED_RESOURCES]=[];
  h.tick();
  assert.ok([a,b].every(c=>c.calls.every(x=>x.action!=='withdraw')));
  assert.equal(h.context.assignmentReport().active,0);
});

test('accepted amounts stay committed through the tick and failed intents free their units',()=>{
  for(const result of [0,-7]){
    const {h,a,b}=setup();
    a.actionResults.withdraw=result;
    h.tick();
    assert.equal(b.calls[0].action,result===0?'harvest':'withdraw');
    assert.equal(h.context.assignmentReport().reasons[result===0?'COMPLETE':'REJECTED'],1);
  }
});

function policy(source, overrides={}) {
  return {
    type:'WITHDRAW',priority:1,demand:50,
    capacity:target=>target.store.energy,
    remaining:()=>5,
    select:available=>available(source)>0 ? source : null,
    execute:()=> 'TRAVEL',
    ...overrides,
  };
}

test('a priority change reselects once, and an emergency blocks a second action until next tick',()=>{
  const {h,a,source,bin,structures,next}=setup();
  h.load('core.memory').initialize();
  const other=bin('other');
  structures.push(other);
  let acted=0, selected=0;
  const execute=()=>{acted++; return 'TRAVEL';};
  const coordinator=()=>h.load('core.assignments').create(h.Memory.enclave);
  let tasks=coordinator();
  tasks.run(a,policy(source,{execute}));
  tasks.run(a,policy(other,{execute}));
  assert.equal(acted,1);
  next(true); tasks=coordinator();
  tasks.run(a,policy(other,{priority:2,select:()=>{selected++;return other;},execute}));
  assert.equal(selected,1);
  assert.equal(acted,2);
  assert.equal(h.load('core.assignments').report('a').job.target,'other');
  next(); tasks=coordinator();
  tasks.interrupt('a'); tasks.interrupt('a');
  assert.ok(tasks.run(a,policy(other,{execute})));
  tasks.finish();
  assert.equal(acted,2);
  next(true); other.store.energy=0;
  assert.equal(coordinator().run(a,policy(other,{execute})),false);
  assert.equal(acted,2);
  assert.deepEqual({...h.load('core.assignments').report().reasons},{PRIORITY:1,PREEMPTED:1});
});

test('progress renews the lease, stationary workers expire and release to a competitor',()=>{
  const {h,a,b,source,next}=setup();
  h.load('core.memory').initialize();
  const create=()=>h.load('core.assignments').create(h.Memory.enclave);
  const duration=h.load('core.config').intervals.assignmentStall;
  const read=()=>h.load('core.assignments').report('a');
  create().run(a,policy(source));
  const first=read().job.expires;
  h.Game.time=first-2; next(true);
  create().run(a,policy(source,{remaining:()=>3,select:()=>assert.fail('selected during valid travel')}));
  assert.equal(read().job.expires,first-1+duration);
  h.Game.time=read().job.expires-2; next();
  create().run(a,policy(source,{remaining:()=>4}));
  assert.equal(read().job.expires,h.Game.time+1);
  next(true);
  const tasks=create();
  assert.equal(tasks.run(a,policy(source)),false);
  assert.ok(tasks.run(b,policy(source)));
  tasks.finish();
  assert.equal(read().reasons.TIMEOUT,1);
  assert.equal(read().reserved,50);
  assert.equal(read().job,undefined);
});

test('schema 1 migrates without interpreting legacy fields as reservations, then survives JSON and a cold reset',()=>{
  const saved=JSON.parse(JSON.stringify(require('./fixtures/memory-v1.json')));
  const h=harness(saved);
  const {room}=h.addRoom();
  const c=h.addWorker(room,'legacyWorker');
  c.memory.task='REFILL';
  c.memory.workTarget='existing';
  const m=h.load('core.memory').initialize();
  assert.equal(m.version,2);
  assert.equal(m.assignments,undefined);
  const target={id:'target',store:store(20)};
  h.Game.getObjectById=()=>target;
  h.load('core.assignments').create(m).run(c,policy(target));
  h.reset(); h.Game.time++;
  const fresh=h.load('core.memory').initialize();
  h.load('core.assignments').create(fresh).run(c,policy(target,{select:()=>assert.fail('lost assignment')}));
  assert.equal(c.memory.workTarget,'existing');
  assert.equal(c.memory.task,'REFILL');
  assert.equal(fresh.colonies[room.name].plannerCursor,12);
  const view=h.load('core.assignments').report(c.name);
  assert.equal(view.job.amount,20);
  assert.equal(view.acquired,1);
  view.job.amount=500;
  assert.equal(h.load('core.assignments').report().reserved,20);
});

test('new owners, skipped turns, rejected routes and action exceptions cannot leak claims',()=>{
  for(const cause of ['DEATH','PREEMPTED','BLOCKED','FAULT']){
    const {h,a,source,next}=setup();
    const create=()=>h.load('core.assignments').create(h.load('core.memory').initialize());
    create().run(a,policy(source));
    next(true);
    if(cause==='DEATH')a.id='new-owner';
    const tasks=create();
    if(cause==='BLOCKED')tasks.run(a,policy(source,{execute:()=> 'BLOCKED'}));
    if(cause==='FAULT')assert.throws(()=>tasks.run(a,policy(source,{execute:()=>{throw Error('fault');}})),/fault/);
    tasks.finish(); tasks.finish();
    const report=h.load('core.assignments').report();
    assert.equal(report.reasons[cause],1);
    assert.equal(report.reserved,0);
    assert.equal(report.active,0);
  }
});

test('defense owns the whole turn and releases a traveling worker’s reservation immediately',()=>{
  const {h,a,b,next,source}=setup();
  h.tick();
  next(true);
  h.load('defense.civilian').run=c=>{if(c===a){c.memory.task='DEFENSE_TAKE_COVER';return true;}return false;};
  h.tick();
  assert.equal(a.calls.length,0);
  assert.equal(a.memory.task,'DEFENSE_TAKE_COVER');
  assert.equal(b.calls[0].target,source);
  assert.equal(h.context.assignmentReport().reasons.PREEMPTED,1);
  assert.equal(h.context.assignmentReport().reserved,50);
});

test('a full worker switches to downgrade protection and frees stock before its teammate runs',()=>{
  const {h,a,b,source,next}=setup();
  h.tick();
  next(true);
  a.store.energy=50;
  a.room.controller.ticksToDowngrade=50;
  h.tick();
  assert.deepEqual(a.calls.map(x=>x.action),['upgradeController']);
  assert.equal(a.memory.task,'PREVENT_DOWNGRADE');
  assert.equal(b.calls[0].target,source);
  assert.equal(h.context.assignmentReport().reasons.PREEMPTED,1);
});

test('a bad target lookup is isolated from other assignments and defense',()=>{
  const {h,source,next,bin,structures}=setup();
  structures.push(bin('second',50,10));
  h.tick();
  next(true);
  const resolve=h.Game.getObjectById;
  h.Game.getObjectById=id=>{if(id===source.id)throw Error('bad reference');return resolve(id);};
  h.tick();
  const log=h.context.assignmentReport();
  assert.equal(log.reasons.FAULT,1);
  assert.equal(log.active,2);
  assert.ok(h.Memory.enclave.alerts['assignment:a']);
  assert.equal(h.context.assignmentReport('b').job.target,'second');
});

test('a live assignment yields to earlier pickup commitments and revalidates storage ownership',()=>{
  const {h,a,b,source,structures,bin,next}=setup();
  delete h.Game.creeps.b;
  source.structureType='storage'; source.my=true;
  const alternate=bin('other',50,8);
  structures.push(alternate);
  h.tick();
  next(true);
  const act=()=>{
    const m=h.Memory.enclave;
    const jobs=h.load('core.assignments').create(m);
    const colony=h.load('colony.snapshot').create(a.room);
    h.load('economy.worker').run(a,colony,m.block,new Map([['pickup:bin',30]]),{assignments:jobs});
    jobs.finish();
  };
  act();
  assert.equal(a.calls[0].amount,20);
  next(); source.my=false;
  act();
  assert.equal(a.calls[0].target,alternate);
  assert.equal(h.load('core.assignments').report().reasons.INVALID,1);
  assert.equal(b.calls.length,0);
});

test('fed colonies with stationary miners skip the coordinator after the last claim has closed',()=>{
  const {h,a,b,next}=setup();
  const tasks=h.load('core.assignments'), create=tasks.create;
  let starts=0;
  tasks.create=(...args)=>{starts++;return create(...args);};
  a.actionResults.withdraw=0;
  h.tick();
  assert.equal(starts,1);
  assert.equal(h.context.assignmentReport().active,0);
  next();
  a.store.energy=50; b.store.energy=50;
  const miner=h.addWorker(a.room,'miner');
  miner.memory.role='miner';
  miner.pos=position(21,20);
  const haul=h.addWorker(a.room,'haul');
  haul.memory.role='hauler';
  h.tick();
  assert.equal(starts,1);
  assert.deepEqual(Object.keys(h.Memory.enclave.alerts),[]);
});

test('travel and accepted quantities together cannot exceed a single tombstone',()=>{
  const {h,a,b,objects,structures}=setup();
  structures.pop();
  const tomb={id:'tomb',store:store(100,100),pos:position(23,25)};
  objects[h.constants.FIND_TOMBSTONES]=[tomb];
  b.store.energy=26;
  const c=h.addWorker(a.room,'c');
  a.pos=position(16,18); b.pos=position(18,18);
  h.tick();
  assert.deepEqual([a,b,c].map(x=>x.calls[0].amount),[50,24,26]);
  assert.equal(h.context.assignmentReport().reserved,74);
  assert.equal(h.context.assignmentReport().reasons.COMPLETE,1);
});
