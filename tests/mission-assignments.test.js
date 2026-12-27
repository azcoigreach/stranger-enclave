'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {position}=require('./harness');
const {world,enemy,defender}=require('./defense-fixture');

function survey(){
  const w=world(),{h,home,remote}=w;
  const c=h.addWorker(home.room,'probe'),target='W3N1',moves=[];
  c.memory.role='scout';
  assert.equal(h.load('operations.survey').claim(c,h.Memory.enclave,target,'routine'),true);
  function run(){
    const m=h.Memory.enclave,work={assignments:h.load('core.assignments').create(m)};
    h.load('operations.survey').choose=()=>{};
    Object.assign(h.load('movement.remote'),{travel:(_,to)=>moves.push(to),route:()=>[],enterRoom:()=>moves.push('enter')});
    h.load('operations.roles').run(c,m,new Map(),work);
    work.assignments.finish();
    return h.load('core.assignments').report(c.name);
  }
  function next(room,x=24){
    h.Game.time++;w.reset();
    if(room){c.room=room;c.pos=position(x,25,room.name);}
  }
  return {w,h,c,target,moves,run,next,remote};
}

test('removing a live lease cancels travel across a reset without reclaiming the destination',()=>{
  const {h,c,target,moves,run,next}=survey();
  run();delete h.Memory.enclave.survey.leases[target];next();
  const state=run();
  assert.deepEqual(moves,[target]);
  assert.equal(c.memory.targetRoom,undefined);
  assert.equal(h.Memory.enclave.survey.leases[target],undefined);
  assert.equal(state.job,undefined);
  assert.equal(state.last.reason,'INVALID');
});

test('verified clearance cancels an unassigned defender in transit',()=>{
  const w=world(),{h,remote}=w;
  const c=defender(w,['move','ranged_attack','heal']);
  enemy(w,remote);w.update();c.memory.defenseRoom=remote.room.name;
  remote.objects[h.constants.FIND_HOSTILE_CREEPS]=[];h.Game.time++;w.reset();w.update();
  const m=h.Memory.enclave;
  assert.equal(m.defense.rooms[remote.room.name].reason,'VERIFYING_CLEARANCE');
  h.load('defense.roles').run(c,m,{assignments:h.load('core.assignments').create(m)});
  assert.equal(c.memory.task,'DEFENSE_RESERVE');
  assert.equal(c.memory.defenseRoom,undefined);
  assert.equal(c.calls.some(a=>a.path?.at(-1).roomName===remote.room.name),false);
});

test('an intermediate border retains the lease and arrival stays separate from observed coverage',()=>{
  const {h,c,remote,target,moves,run,next}=survey();
  const first=run();
  assert.equal(first.job.type,'SURVEY');
  assert.equal(first.job.target,target);
  assert.equal(first.reserved,0);
  assert.equal(first.lastArrival,undefined);
  next(remote.room,0);
  const crossing=run();
  assert.equal(crossing.task,'SCOUT_ENTER');
  assert.equal(crossing.acquired,1);
  assert.equal(crossing.job.missionSince,first.job.missionSince);
  assert.equal(crossing.lastArrival,undefined);
  const report=()=>h.load('reporting.survey').report();
  const age=()=>report().rooms.find(r=>r.name===target).age;
  assert.equal(age(),null);
  next(h.addRoom(target,{level:1}).room,0);
  const arrived=run();
  assert.equal(arrived.job,undefined);
  assert.equal(arrived.last.reason,'COMPLETE');
  assert.equal(arrived.lastArrival.room,target);
  assert.equal(report().scouts[0].lastArrival.tick,h.Game.time);
  assert.equal(age(),null);
  h.load('territory.intel').observe(c.room,h.Memory.enclave);
  assert.equal(age(),0);
  assert.deepEqual(moves,[target,'enter','enter']);
});

test('a peer observation retires a stale target without attributing arrival to the traveling scout',()=>{
  const {h,target,moves,run,next}=survey();
  run();next();
  h.load('territory.intel').observe(h.addRoom(target).room,h.Memory.enclave);
  const state=run();
  assert.equal(state.job,undefined);
  assert.equal(state.lastArrival,undefined);
  assert.deepEqual(moves,[target]);
});

test('danger at a crossing preempts travel before border settlement and releases the lease',()=>{
  const {w,h,c,remote,target,moves,run,next}=survey();
  run();next(remote.room,0);
  enemy(w,remote);w.observe();
  const state=run();
  assert.equal(state.job,undefined);
  assert.equal(state.task,'SCOUT_RETREAT');
  assert.equal(state.lastArrival,undefined);
  assert.equal(h.Memory.enclave.survey.leases[target],undefined);
  assert.deepEqual(moves,[target,c.memory.home]);
});

test('a completed first tower cancels the guard trip without inventing an arrival',()=>{
  const w=world(),{h,home,remote}=w;
  remote.controller.my=true;remote.controller.owner=home.controller.owner;
  const c=defender(w,['move','ranged_attack']);
  Object.assign(c.memory,{role:'spawnGuard',targetRoom:remote.room.name});
  function run(){
    const m=h.Memory.enclave,assignments=h.load('core.assignments');
    h.load('defense.guard').run(c,m,{assignments:assignments.create(m)});
    return assignments.report(c.name);
  }
  assert.equal(run().job.type,'GUARD');
  h.Game.time++;w.reset();c.calls=[];
  remote.objects[h.constants.FIND_STRUCTURES].push({my:true,structureType:'tower'});
  const handoff=run();
  assert.equal(handoff.job,undefined);
  assert.equal(handoff.last.reason,'COMPLETE');
  assert.equal(handoff.task,'DEFENSE_RESERVE');
  assert.equal(handoff.lastArrival,undefined);
  assert.equal(c.memory.role,'defender');
  assert.deepEqual(c.calls,[]);
});

test('a reused scout name cannot inherit a dead scout’s lease or move on its order',()=>{
  const {h,c,target,moves,run,next}=survey();
  run();next();c.id='replacement';
  const replacement=run();
  assert.equal(replacement.job,undefined);
  assert.equal(replacement.reasons.DEATH,1);
  assert.equal(h.Memory.enclave.survey.leases[target],undefined);
  assert.deepEqual(moves,[target]);
});

test('a wounded responder returns fire and disengages instead of advancing on an active order',()=>{
  const w=world(),{h,home,remote}=w;
  const c=defender(w,['move','move','ranged_attack','heal']);
  enemy(w,remote);w.update();
  const m=h.Memory.enclave,incident=m.defense.rooms[remote.room.name];
  incident.assigned=[c.name];c.memory.defenseRoom=remote.room.name;
  const raider=enemy(w,home,['attack','move'],{pos:position(23,24,home.room.name)});
  w.observe();c.hits=280;
  const movement=h.load('defense.movement');
  const orders=[];
  movement.disengage=()=>{orders.push('flee');return 0;};
  movement.move=()=>{orders.push('advance');return 0;};
  const assignments=h.load('core.assignments'),work={assignments:assignments.create(m)};
  h.load('defense.roles').run(c,m,work);
  const result=assignments.report(c.name);
  assert.equal(result.job.target,remote.room.name);
  assert.equal(result.task,'DEFENSE_RECOVER');
  assert.equal(result.lastArrival,undefined);
  assert.deepEqual(orders,['flee']);
  assert.ok(c.calls.some(a=>a.action==='rangedAttack'&&a.target===raider));
});

test('a guard retains an unseen order across reset and waits when intel expires until ownership is verified',()=>{
  const w=world(),{h,home,remote}=w,target=remote.room.name;
  remote.controller.my=true;remote.controller.owner=home.controller.owner;
  w.observe();
  const c=defender(w,['move','ranged_attack']);
  Object.assign(c.memory,{role:'spawnGuard',targetRoom:target});
  function run(){
    const m=h.Memory.enclave,assignments=h.load('core.assignments');
    const jobs=assignments.create(m);
    h.load('defense.guard').run(c,m,{assignments:jobs});
    jobs.finish();
    return assignments.report(c.name);
  }
  const original=run();
  delete h.Game.rooms[target];h.Game.time++;w.reset();c.calls=[];
  const crossing=run();
  assert.equal(c.memory.role,'spawnGuard');
  assert.equal(c.memory.targetRoom,target);
  assert.equal(crossing.job.missionSince,original.job.missionSince);
  assert.equal(crossing.acquired,1);
  assert.equal(crossing.lastArrival,undefined);
  assert.ok(c.calls.some(a=>a.path?.at(-1).roomName===target));
  h.Game.time++;c.calls=[];
  h.Memory.enclave.intel[target].unsafeUntil=h.Game.time+2;
  assert.equal(run().task,'GUARD_AWAIT_VISION');
  assert.deepEqual(c.calls,[]);
  for(let i=0;i<26;i++){
    h.Game.time++;c.calls=[];
    assert.equal(run().acquired,1);
  }
  assert.equal(c.memory.task,'GUARD_AWAIT_VISION');
  assert.deepEqual(c.calls,[]);
  h.Game.rooms[target]=remote.room;remote.controller.my=false;h.Game.time++;w.reset();
  const lost=run();
  assert.equal(lost.job,undefined);
  assert.equal(lost.last.reason,'INVALID');
  assert.equal(c.memory.role,'defender');
  assert.equal(c.memory.targetRoom,undefined);
});
