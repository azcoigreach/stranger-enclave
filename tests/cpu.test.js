'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {world,enemy,defender}=require('./defense-fixture');
const {harness,position}=require('./harness');

test('dispatch skips impossible routes, then responds immediately when healing disappears',()=>{
  const w=world(),{h,home,remote}=w;
  const foe=enemy(w,remote,['ranged_attack',...Array(25).fill('heal')]);
  const fighter=defender(w,['move','ranged_attack']);
  const movement=h.load('defense.movement'),search=movement.path;
  let calls=0;
  movement.path=(...args)=>{calls++;return search(...args);};
  w.update();
  assert.equal(h.Memory.enclave.defense.rooms[remote.room.name].reason,'NO_AFFORDABLE_COUNTER');
  assert.equal(calls,0);
  h.Game.time++;
  foe.body=[{type:'attack',hits:100}];foe.hits=foe.hitsMax=100;
  fighter.ticksToLive=1;
  w.update();
  assert.equal(calls,1);
  assert.equal(h.Memory.enclave.defense.rooms[remote.room.name].request.sponsor,home.room.name);
});

test('room snapshots avoid repeated shard scans, including after a reset',()=>{
  const h=harness(),{room}=h.addRoom(),other=h.addRoom('W6N1').room;
  const worker=h.addWorker(room,'local'), visitor=h.addWorker(other,'visitor');
  let scans=0;
  h.Game.creeps=new Proxy(h.Game.creeps,{ownKeys(o){scans++;return Reflect.ownKeys(o);}});
  for(let tick=1;tick<=3;tick++){
    if(tick===3)h.reset();
    h.Game.time=tick;
    const snapshot=h.load('colony.snapshot');
    snapshot.begin();
    for(let i=0;i<20;i++)assert.deepEqual(Array.from(snapshot.create(room).workers,c=>c.name),['local']);
    visitor.room=room;
    visitor.memory.home=other.name;
    worker.memory.role='pioneer';
    assert.equal(snapshot.create(room).workers.length,0);
    worker.memory.role='bootstrap';
  }
  assert.equal(scans,3);
});

test('survey of multiple sponsors reads each room map once, respects closures next tick',()=>{
  const h=harness();
  const homes=['W3N1','W4N1','W5N1'];
  for(const n of homes){
    const {room}=h.addRoom(n,{level:4});
    room.energyCapacityAvailable=800;
    h.addWorker(room,n+'a');h.addWorker(room,n+'b');
  }
  const m=h.load('core.memory').initialize();
  for(const n of homes)m.colonies[n]={};
  const exits={W3N1:{7:'W4N1'},W4N1:{3:'W3N1',7:'W5N1'},W5N1:{3:'W4N1',7:'W6N1'},W6N1:{3:'W5N1'}};
  let reads=0,status=0;
  h.Game.map.describeExits=n=>{reads++;return exits[n];};
  h.Game.map.getRoomStatus=()=>{status++;return {status:'normal'};};
  const survey=h.load('operations.survey');
  assert.deepEqual(Array.from(survey.plan(m).work),['W6N1']);
  assert.ok(reads<=4&&status<=4,JSON.stringify({reads,status}));
  h.Game.time++;
  h.Game.map.getRoomStatus=()=>({status:'closed'});
  assert.equal(survey.plan(m).work.length,0);
});

test('CPU scales by owned controllers and remains capped by shard allocation',()=>{
  const h=harness(),cpu=h.load('core.cpu');
  h.Game.cpu.limit=260;
  assert.deepEqual([0,1,4,12,72].map(cpu.target),[20,30,60,140,260]);
  h.Game.cpu.limit=15;
  assert.equal(cpu.target(1),15);
  h.Game.cpu.limit=260;
  const {room}=h.addRoom();
  h.addRoom('W6N1').controller.my=false;
  h.addWorker(room);
  h.tick();
  assert.equal(h.context.cpuReport().target,30);
  assert.equal(h.context.cpuReport().profile,undefined);
  h.Game.time++;h.Game.cpu.bucket-=25;
  h.tick();
  assert.equal(h.context.cpuReport().bucketChange,-25);
});

test('nested CPU timers reconcile with elapsed time and stop after a bounded window across reset',()=>{
  const h=harness(),{room}=h.addRoom();
  h.addWorker(room);
  const m=h.load('core.memory').initialize();
  m.profileTicks=500;
  let used=0;
  h.Game.cpu.getUsed=()=>used;
  for(let i=1;i<=101;i++){
    h.Game.time=i;
    if(i===51)h.reset();
    const cpu=h.load('core.cpu'),mem=h.Memory.enclave;
    used=2;
    cpu.begin(mem,1);
    h.load('core.runtime').guard(mem,'worker:worker',()=>{
      used+=4;
      cpu.measure('movement',()=>{used+=3;cpu.measure('routes',()=>{used+=2;});});
      used++;
    });
    used+=2;
    cpu.finish(mem);
    h.persistMemory();
  }
  const p=h.Memory.enclave.cpu.profile;
  assert.equal(h.Memory.enclave.profileTicks,0);
  assert.equal(p.ticks,100);
  assert.equal(p.to,100);
  assert.equal(p.shared.init,200);
  const r=p.rooms[room.name];
  assert.deepEqual(r,{routes:200,movement:300,workers:500});
  assert.equal(p.unattributed,200);
  assert.equal(p.total,1400);
  assert.equal(p.overhead,0);
});

test('soft budget ages jobs across resets while bucket and tick headroom stay mandatory',()=>{
  const h=harness();h.addRoom();
  h.load('core.memory').initialize();
  let used=31;
  h.Game.cpu.getUsed=()=>used;
  const calls=[];
  for(let t=1;t<=30;t++){
    if(t===10)h.reset();
    h.Game.time=t;
    h.Game.cpu.bucket=t===26?0:5000;
    used=t===27?498:31;
    const cpu=h.load('core.cpu'),m=h.Memory.enclave;
    cpu.begin(m,1);
    const schedule=cpu.scheduler(m);
    for(const key of ['planning:W5N1','claim-ranking','visual:W5N1'])
      schedule(key,allowed=>{assert.ok(allowed());calls.push([key,t]);});
    if(t<=27)assert.equal(m.cpu.deferred['claim-ranking'].reason,t===26?'LOW_BUCKET':t===27?'TICK_LIMIT':'ROOM_BUDGET');
    cpu.finish(m);
    h.persistMemory();
  }
  assert.deepEqual(calls,[['claim-ranking',28],['planning:W5N1',29]]);
});

test('over-budget essential work runs and deferred construction retries off cadence',()=>{
  const h=harness(),{room,spawn,objects}=h.addRoom('W5N1',{level:2});
  objects[h.constants.FIND_STRUCTURES].push({structureType:'extension',my:true,pos:position(29,26,room.name)});
  const c=h.addWorker(room);
  h.Game.cpu.getUsed=()=>40;
  h.Game.time=12;h.tick();
  assert.equal(h.context.cpuReport().deferred['planning:W5N1'].reason,'ROOM_BUDGET');
  assert.equal(spawn.calls.length,1);
  assert.equal(c.calls[0].action,'harvest');
  assert.equal(h.Memory.enclave.defense.tick,12);
  objects[h.constants.FIND_STRUCTURES].pop();
  h.Game.time=13;h.reset();h.Game.cpu.getUsed=()=>1;h.tick();
  assert.deepEqual(room.siteCalls,[{x:29,y:26,type:'extension'}]);
  const pending=h.context.cpuReport().deferred;
  assert.deepEqual(Object.keys(pending),['visual:W5N1']);
  assert.equal(pending['visual:W5N1'].reason,'VISUAL_PRESSURE');
});

test('station geometry survives a same-size handoff and invalidates on new obstacles',()=>{
  const h=harness(),{room,objects,spawn}=h.addRoom();
  const first=h.addWorker(room,'old');
  const snapshot=h.load('colony.snapshot'),stations=h.load('economy.stations');
  const search=spawn.pos.findPathTo;
  let paths=0;
  spawn.pos.findPathTo=(...args)=>{paths++;return search(...args);};
  snapshot.begin();
  const old=stations.forWorker(first,snapshot.create(room));
  assert.ok(old&&paths>0);
  const initial=paths;
  delete h.Game.creeps.old;
  const second=h.addWorker(room,'new');
  h.Game.time++;snapshot.begin();
  const next=stations.forWorker(second,snapshot.create(room));
  assert.deepEqual([next.x,next.y],[old.x,old.y]);
  assert.equal(paths,initial);
  objects[h.constants.FIND_STRUCTURES].push({id:'blocker',structureType:'extension',pos:old,my:true});
  h.Game.time++;snapshot.begin();
  const alternate=stations.forWorker(second,snapshot.create(room));
  assert.ok(paths>initial);
  assert.notDeepEqual([alternate.x,alternate.y],[old.x,old.y]);
});

test('full-loop profiling survives faults without changing the observation or pixel gates',()=>{
  const h=harness(),{room}=h.addRoom();
  const actor=h.addWorker(room,'worker');
  const m=h.load('core.memory').initialize();
  m.profileTicks=1;
  m.pixels={enabled:true};
  actor.harvest=()=>{throw Error('harvest failed');};
  let used=0;
  h.Game.cpu.getUsed=()=>++used;
  h.tick();
  const report=h.context.cpuReport(),p=report.profile;
  assert.equal(report.actual,p.total);
  assert.ok(p.overhead>0&&p.rooms[room.name].workers>0);
  assert.ok(p.shared.reporting>0&&m.observation.current.ticks===1);
  assert.equal(m.alerts['worker:worker'].message,'Error: harvest failed');
  assert.equal(m.pixels.reason,'UNSUPPORTED');
  const sum=row=>Object.values(row).reduce((total,n)=>total+n,0);
  assert.equal(sum(p.shared)+sum(p.rooms[room.name])+p.unattributed+p.overhead,p.total);
});
