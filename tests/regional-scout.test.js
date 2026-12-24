'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,position}=require('./harness');

function region(){
  const h=harness(),homes=['E21S41','E22S41','E21S42','E22S42','E24S42','E24S44','E28S42','E22S48','E28S48','E27S48','E21S45'];
  const rooms=homes.map(name=>h.addRoom(name,{level:4}));
  const m=h.load('core.memory').initialize();
  const territory=h.load('territory.policy');
  h.Game.map.describeExits=name=>{
    const {x,y}=territory.coordinates(name);
    return Object.fromEntries([[1,x,y-1],[3,x+1,y],[5,x,y+1],[7,x-1,y]].map(([d,a,b])=>[d,territory.roomName(a,b)]).filter(([,n])=>territory.contains(n,m.block)));
  };
  h.context.PathFinder.search=(from,goal)=>({incomplete:false,path:[position(25,24,goal.pos.roomName)],cost:1});
  h.Game.map.findRoute=(from,to,options)=>{
    const queue=[[from,[]]],seen=new Set([from]);
    for(const [room,route] of queue)for(const [exit,next] of Object.entries(h.Game.map.describeExits(room))){
      if(seen.has(next)||options.routeCallback(next,room)===Infinity)continue;
      const path=[...route,{room:next,exit:Number(exit)}];
      if(next===to)return path;
      seen.add(next);queue.push([next,path]);
    }
    return h.constants.ERR_NO_PATH;
  };
  for(const {room} of rooms){
    h.load('territory.intel').observe(room,m);
    m.colonies[room.name]={lastSeen:1,level:4,reason:'THROUGHPUT_READY',expansion:{resurvey:[]}};
  }
  const request=room=>h.load('operations.remote').request(h.load('colony.snapshot').create(room),h.Memory.enclave,h.Memory.enclave.colonies[room.name]);
  const scout=(room,name)=>{const c=h.addWorker(room,name);c.memory.role='scout';c.ticksToLive=1400;return c;};
  return {h,rooms,m,request,scout};
}

test('eleven sponsors share four routine scouts across an 81-room survey',()=>{
  const {rooms,request,scout}=region(),homes=[];
  for(const {room} of rooms)if(request(room)?.role==='scout'){homes.push(room.name);scout(room,room.name);}
  assert.equal(homes.length,4);
  assert.ok(homes.some(n=>n.includes('28'))&&homes.some(n=>n.endsWith('48')));
  for(const {room} of rooms)assert.notEqual(request(room)?.role,'scout');
});

test('two scouts do not claim the same northwest survey and retain leases across global reset',()=>{
  const {h,m,rooms,scout}=region(),room=rooms[0].room;
  m.colonies[room.name].expansion.resurvey=['E23S41'];
  const a=scout(room,'a'),b=scout(room,'b');
  for(const c of [a,b])h.load('operations.scout').run(c,m);
  assert.ok(a.memory.targetRoom&&b.memory.targetRoom);
  assert.notEqual(a.memory.targetRoom,b.memory.targetRoom);
  const target=a.memory.targetRoom,search=h.context.PathFinder.search;h.reset();h.Game.time++;
  h.context.PathFinder.search=search;
  h.load('operations.scout').run(a,h.Memory.enclave);
  assert.equal(a.memory.targetRoom,target);
  assert.equal(h.Memory.enclave.survey.leases[target].scout,'a');
});

test('a repeated short A-B-A-B crossing cools only the failing approach',()=>{
  const {h,m,rooms,scout}=region(),a=rooms[0].room,b=rooms[1].room,c=scout(a,'loop');
  const survey=h.load('operations.survey');
  for(const [i,room] of [a,b,a,b].entries()){
    h.Game.time=10+i;c.room=room;c.pos=position(i%2?0:49,24,room.name);
    survey.progress(c,m);
  }
  assert.ok(c.memory.scoutBlockedExits[a.name+'/'+b.name]>h.Game.time);
  assert.equal(c.memory.scoutBlocked?.[b.name],undefined);
});

test('CPU deferral recovers, dead leases are reclaimed, and an expiring scout can be replaced',()=>{
  const {h,m,rooms,request,scout}=region(),room=rooms.find(({room})=>request(room)?.role==='scout').room;
  const c=scout(room,'first'),service=h.load('operations.scout');
  h.Game.cpu.bucket=0;service.run(c,m);
  assert.equal(c.memory.task,'SCOUT_DEFERRED_CPU');assert.notEqual(request(room)?.role,'scout');
  h.Game.time++;h.Game.cpu.bucket=10000;service.run(c,m);
  const target=c.memory.targetRoom;assert.ok(target);assert.notEqual(request(room)?.role,'scout');
  c.ticksToLive=60;assert.equal(request(room)?.role,'scout');
  delete h.Game.creeps.first;h.reset();h.Game.time++;const next=h.Memory.enclave;
  h.load('operations.survey').clean(next);assert.equal(next.survey.leases[target],undefined);
});

test('continuous priority demand and a campaign cannot take every ordinary survey',()=>{
  const {h,m,rooms,scout}=region(),room=rooms[0].room,c=scout(room,'shared'),survey=h.load('operations.survey');
  m.colonies[room.name].expansion.resurvey=['E23S41'];
  m.claimRanking={resurvey:['E23S42','E29S49']};
  for(let i=0;i<2;i++){
    survey.choose(c,m);assert.equal(m.survey.leases[c.memory.targetRoom].kind,'priority');
    survey.release(c,m);h.Game.time++;
  }
  m.campaign={home:room.name,recon:'E29S41',phase:'survey'};
  survey.choose(c,m);assert.equal(m.survey.leases[c.memory.targetRoom].kind,'routine');
  assert.notEqual(c.memory.targetRoom,'E23S41');
});

test('failed approach, brief transit and stationary traffic have distinct recovery behavior',()=>{
  const {h,m,rooms,scout}=region(),c=scout(rooms[0].room,'scan'),survey=h.load('operations.survey');
  const a=rooms[0].room,b=rooms[1].room;
  for(const [i,room] of [a,b,a].entries()){h.Game.time=10+i;c.room=room;c.pos=position(5,5,room.name);survey.progress(c,m);}
  assert.equal(m.survey?.loops||0,0);
  c.memory.targetRoom='E23S41';c.memory.moveGoal={roomName:b.name,tick:12};h.Game.time=13;survey.progress(c,m);
  for(let i=0;i<15;i++){h.Game.time++;survey.progress(c,m);}
  assert.ok(m.survey.edges[a.name+'/'+b.name]>h.Game.time);assert.equal(c.memory.targetRoom,undefined);
  assert.ok(survey.distances(m,[a.name],m.survey.edges)[b.name]>1);
});

test('alternating exit tiles yields the edge, and a single retreat never counts as a loop',()=>{
  const {h,m,rooms,scout}=region(),c=scout(rooms[0].room,'edge'),survey=h.load('operations.survey');
  const room=c.room.name;c.memory.task='SCOUT_EDGE';
  for(const [i,x] of [49,48,49,48,49,48].entries()){h.Game.time=25+i;c.pos=position(x,25,room);survey.progress(c,m);}
  assert.equal(m.survey.loops,1);
  assert.ok(m.survey.edges[room+'/E22S41']>h.Game.time);
});

test('regional report is read-only and distinguishes undiscovered, disconnected and unsafe rooms across resets',()=>{
  const {h,m,rooms}=region();const describe=h.Game.map.describeExits;
  h.Game.map.describeExits=n=>n==='E29S49'?{}:Object.fromEntries(Object.entries(describe(n)).filter(([,v])=>v!=='E29S49'));
  m.intel.E29S48={kind:'controller',lastSeen:1,unsafeUntil:1000};
  const before=JSON.stringify(h.Memory),calls=rooms.map(r=>r.spawn.calls.length);
  const report=h.load('reporting.survey').report();
  assert.equal(report.rooms.length,81);assert.equal(report.map.length,9);
  assert.equal(report.rooms.find(r=>r.name==='E29S49').status,'unreachable');
  assert.equal(report.rooms.find(r=>r.name==='E29S48').status,'restricted');assert.ok(report.unknown>0);
  assert.equal(JSON.stringify(h.Memory),before);assert.deepEqual(rooms.map(r=>r.spawn.calls.length),calls);
  h.reset();h.Game.time=1001;assert.equal(h.load('reporting.survey').report().rooms.find(r=>r.name==='E29S48').reachable,true);
});

test('accepted scouts count once during spawn visibility gaps and sponsor reallocation',()=>{
  const {h,m,rooms,request,scout}=region(),survey=h.load('operations.survey');
  const home=rooms.find(({room})=>request(room)?.role==='scout').room;
  survey.accepted(m,'pending',home.name,'E23S41');
  assert.equal(request(home)?.role,undefined);assert.equal(survey.roster(m).size,1);
  h.reset();const state=h.Memory.enclave;h.Game.time++;
  home.find(h.constants.FIND_STRUCTURES).find(x=>x.structureType==='spawn').spawning={name:'pending'};
  h.load('operations.survey').clean(state);assert.equal(state.survey.leases.E23S41.scout,'pending');
  const c=scout(home,'pending');c.memory.targetRoom='E23S41';
  assert.equal(h.load('operations.survey').roster(state).size,1);
  for(let i=0;i<3;i++)scout(rooms[1].room,'displaced'+i);
  for(const {room} of rooms)assert.notEqual(request(room)?.role,'scout');
});

test('a campaign observation yields ordinary work while its objective drops out of vision',()=>{
  const {h,m,rooms,scout}=region(),home=rooms[0].room,c=scout(home,'recon'),recon='E23S41';
  m.campaign={home:home.name,recon,phase:'survey'};
  const service=h.load('operations.survey');
  service.claim(c,m,recon,'campaign');
  const objective=h.addRoom(recon);objective.controller.my=false;
  c.room=objective.room;c.pos=position(20,20,recon);m.intel[recon]={kind:'controller',lastSeen:h.Game.time};
  h.load('operations.scout').run(c,m);
  assert.ok(m.survey.campaignAfter>h.Game.time);assert.notEqual(c.memory.targetRoom,recon);
  delete h.Game.rooms[recon];c.room=home;c.pos=position(20,20,home.name);h.Game.time+=6;
  service.release(c,m);service.choose(c,m);assert.notEqual(c.memory.targetRoom,recon);
});

test('all safe reachable rooms eventually get leases while northwest resurvey is continuously requested',()=>{
  const {h,m,rooms,scout}=region(),survey=h.load('operations.survey'),names=rooms.map(r=>r.room.name);
  const c=scout(rooms[0].room,'tour');
  m.colonies[names[0]].expansion.resurvey=['E23S41'];
  const visited=new Set(names);
  for(let i=0;i<400&&visited.size<81;i++){
    h.Game.time=300+i*40;survey.choose(c,m);const n=c.memory.targetRoom;
    if(!n)continue;
    visited.add(n);m.intel[n]={kind:'controller',lastSeen:h.Game.time};survey.release(c,m);
  }
  assert.equal(visited.size,81);
});

test('regional scouts depart before the refresh deadline and release only on a newer observation',()=>{
  const {h,m,rooms,scout}=region(),room=rooms[0].room,c=scout(room,'early'),target='E23S41';
  h.Game.time=1000;
  for(const n of h.load('territory.policy').rooms(m.block))if(!m.intel[n])m.intel[n]={kind:'controller',lastSeen:1000};
  m.intel[target].lastSeen=800;
  h.load('operations.scout').run(c,m);assert.equal(c.memory.targetRoom,target);
  h.Game.time++;h.load('operations.scout').run(c,m);assert.equal(c.memory.targetRoom,target);
  m.intel[target].lastSeen=++h.Game.time;
  h.load('operations.scout').run(c,m);assert.notEqual(c.memory.targetRoom,target);
});

test('overdue distant surveillance outranks a repeatedly late adjacent refresh on an ordinary turn',()=>{
  const {h,m,rooms,scout}=region(),room=rooms[0].room,c=scout(room,'fair');
  for(const {room:r,spawn} of rooms.slice(4)){r.controller.my=false;delete h.Game.spawns[spawn.name];delete m.colonies[r.name];}
  h.Game.time=5000;
  for(const n of h.load('territory.policy').rooms(m.block))m.intel[n]={...m.intel[n],kind:'controller',lastSeen:5000};
  m.intel.E23S41.lastSeen=4450;m.intel.E29S49.lastSeen=1500;
  h.load('operations.survey').choose(c,m);
  assert.equal(c.memory.targetRoom,'E29S49');
});
