'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness');
const {world,enemy}=require('./defense-fixture');

test('full bucket overload never lends to cosmetics and still services each planner',()=>{
  const h=harness(),turns={},visuals=[];
  h.addRoom();h.load('core.memory').initialize();
  let used=38;
  h.Game.cpu.getUsed=()=>used;
  for(let t=1;t<=65;t++){
    h.Game.time=t;
    if(t===20)h.reset();
    const cpu=h.load('core.cpu'),m=h.Memory.enclave;
    cpu.begin(m,1);
    const schedule=cpu.scheduler(m);
    schedule('visual:W5N1',()=>visuals.push(t));
    for(const n of ['W3N1','W4N1','W5N1'])schedule('planning:'+n,()=>{(turns[n]??=[]).push(t);});
    cpu.finish(m);h.persistMemory();
  }
  assert.deepEqual(visuals,[]);
  assert.equal(Object.keys(turns).length,3);
  for(const range of Object.values(turns)){
    assert.ok(range[0]<=28);
    assert.ok(range[1]-range[0]<=28);
  }
  const report=h.load('core.cpu').report();
  assert.equal(report.schedule['visual:W5N1'].age,64);
  assert.equal(report.schedule['visual:W5N1'].next,66);
  assert.equal(report.schedule['planning:W3N1'].lastCpu,0);
});

test('measured mandatory work constrains early admission and a reset retains the estimate',()=>{
  const h=harness();h.addRoom();h.load('core.memory').initialize();
  let used=1;h.Game.cpu.getUsed=()=>used;
  const calls=[];
  for(let t=1;t<=2;t++){
    h.Game.time=t;
    if(t===2)h.reset();
    const m=h.Memory.enclave,cpu=h.load('core.cpu');
    used=t===1?1:16;
    cpu.begin(m,1);
    const s=cpu.scheduler(m);
    s('regional',()=>{calls.push(t);used+=2;},undefined,undefined,true);
    used+=14;s.late();
    s.reporting();used+=2;s.cosmetics();
    cpu.finish(m);
  }
  assert.deepEqual(calls,[1]);
  assert.equal(h.Memory.enclave.cpu.deferred.regional.reason,'MANDATORY_RESERVE');
});

test('raid response, emergency spawning and harvesting run under pressure, then visuals recover last',()=>{
  const w=world(),{h,home}=w;enemy(w,home);
  const worker=h.addWorker(home.room);
  const events=[];
  let used=41;
  h.Game.cpu.getUsed=()=>used;
  const draw=h.load('planning.visual');
  draw.draw=()=>events.push('visual');
  const observation=h.load('reporting.observation'),record=observation.record;
  observation.record=(...args)=>{events.push('record');return record(...args);};
  h.tick();
  assert.equal(h.Memory.enclave.defense.tick,h.Game.time);
  assert.ok(home.spawn.calls.length);
  assert.ok(worker.calls.length);
  assert.deepEqual(events,['record']);
  home.objects[h.constants.FIND_HOSTILE_CREEPS]=[];
  used=1;
  for(let i=0;i<35;i++){
    h.Game.time++;h.Game.cpu.bucket=i<15?2000:10000;
    events.length=0;h.tick();
    if(i<15)assert.ok(!events.includes('visual'));
  }
  assert.deepEqual(events,['record','visual']);
});

test('the active tick cutoff stops a large overlay between batches',()=>{
  const {h,home}=world(),marks=[];
  home.room.visual={text:label=>marks.push(label)};
  const batch=h.load('core.config').pressure.visualBatch;
  const buildings=Array.from({length:batch*2},(_,i)=>({x:i+1,y:15,type:'tower'}));
  const colony=h.load('colony.snapshot').create(home.room);
  h.load('planning.visual').draw(colony,{layout:{buildings}},()=>marks.length<batch);
  assert.equal(marks.length,batch);
});

test('completed structures and duplicate plan entries do not consume the overlay batch',()=>{
  const {h,home}=world(),marks=[];
  home.room.visual={text:label=>marks.push(label)};
  const batch=h.load('core.config').pressure.visualBatch;
  const placed=Array.from({length:batch},(_,i)=>({x:i+1,y:15,type:'extension'}));
  const buildings=[...placed,{x:18,y:15,type:'tower'}];
  const colony=h.load('colony.snapshot').create(home.room);
  colony.structures=placed.map(pos=>({structureType:pos.type,pos,my:true}));
  let checks=0;
  const record={layout:{buildings},perimeter:{tiles:[{type:'rampart',x:20,y:16}]},
    mature:{status:'RESERVED',buildings:Array(batch).fill(buildings[batch])}};
  h.load('planning.visual').draw(colony,record,()=>++checks===1);
  assert.deepEqual(marks,['T','R']);
  assert.equal(checks,1);
});

test('a partial overlay resumes across suppression and reset and clears its wait after a complete pass',()=>{
  const {h,home}=world(),room=home.room,marks=[];
  room.visual={text:(_,x)=>marks.push(x)};
  const batch=h.load('core.config').pressure.visualBatch;
  const record={layout:{buildings:Array.from({length:batch+3},(_,i)=>({x:i+1,y:15,type:'tower'}))}};
  const key='visual:'+room.name;
  for(let t=1;t<=4;t++){
    h.Game.time=t;
    if(t===2)h.reset();
    const cpu=h.load('core.cpu'),m=h.Memory.enclave;
    const colony=h.load('colony.snapshot').create(room);
    h.Game.cpu.bucket=t===2?500:10000;
    marks.length=0;
    cpu.begin(m,1);
    const schedule=cpu.scheduler(m);
    schedule.visual(room.name,(allowed,offset)=>h.load('planning.visual').draw(colony,record,
      ()=>allowed()&&(t===4||marks.length<batch),offset));
    cpu.finish(m);
    if(t<4){
      assert.equal(m.cpu.deferred[key].reason,t===2?'LOW_BUCKET':'VISUAL_PARTIAL');
      assert.equal(cpu.report().schedule[key].age,t-1);
    }else{
      assert.equal(m.cpu.deferred[key],undefined);
      assert.equal(marks.length,batch+3);
    }
    if(t===1)assert.equal(marks.length,batch);
    if(t===2)assert.deepEqual(marks,[]);
    if(t===3)assert.deepEqual(marks.slice(0,3),[batch+1,batch+2,batch+3]);
  }
});
