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
    room.energyCapacityAvailable=550;
    for(const id of [1,2])h.addWorker(room,room.name+'-local-'+id);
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
  assert.equal(m.survey.edges[a.name+'/'+b.name],undefined);
  assert.ok(c.memory.scoutBlockedExits[a.name+'/'+b.name]>h.Game.time);assert.equal(c.memory.targetRoom,undefined);
  assert.equal(survey.distances(m,[a.name],m.survey.edges)[b.name],1);
  assert.ok(survey.distances(m,[a.name],c.memory.scoutBlockedExits)[b.name]>1);
});

test('alternating exit tiles yields the edge, and a single retreat never counts as a loop',()=>{
  const {h,m,rooms,scout}=region(),c=scout(rooms[0].room,'edge'),survey=h.load('operations.survey');
  const room=c.room.name;c.memory.task='SCOUT_EDGE';
  for(const [i,x] of [49,48,49,48,49,48].entries()){h.Game.time=25+i;c.pos=position(x,25,room);survey.progress(c,m);}
  assert.equal(m.survey.loops,1);
  assert.ok(c.memory.scoutBlockedExits[room+'/E22S41']>h.Game.time);
  assert.deepEqual(Object.keys(m.survey.edges),[]);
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

function corridors(h,links){
  const graph={};
  for(const [a,b] of links){
    const policy=h.load('territory.policy'),p=policy.coordinates(a),q=policy.coordinates(b);
    const side=q.x>p.x?3:q.x<p.x?7:q.y>p.y?5:1;
    (graph[a]||={})[side]=b;(graph[b]||={})[(side+3)%8+1]=a;
  }
  h.Game.map.describeExits=n=>graph[n]||{};
}

test('foreign campaign arrival retreats without poisoning its approach, armed arrivals back off progressively',()=>{
  const {h,m,rooms,scout}=region(),home=rooms[0].room,c=scout(home,'campaign'),target='E23S41';
  m.campaign={home:home.name,recon:target,phase:'survey'};
  const s=h.load('operations.survey'),run=()=>h.load('operations.scout').run(c,m);
  let end=0;
  for(const dangerous of [false,true,true,true]){
    h.Game.time=Math.max(100,end+1);c.pos=position(48,25,home.name);c.room=home;
    s.progress(c,m);s.claim(c,m,target,'campaign');
    c.room=h.addRoom(target).room;c.room.controller.my=false;c.pos=position(0,25,target);h.Game.time++;
    m.intel[target]={kind:'controller',owner:'Opponent',lastSeen:h.Game.time,unsafeUntil:dangerous?h.Game.time+1500:0,
      hostiles:dangerous?[{attack:1,parts:{attack:1}}]:[]};
    run();assert.equal(c.memory.task,'SCOUT_RETREAT');
    const edge=m.survey.edges[home.name+'/'+target];
    if(!dangerous)assert.equal(edge,undefined);else assert.ok(edge>h.Game.time);
    const delay=m.survey.campaignAfter-h.Game.time;
    if(dangerous&&end)assert.ok(delay<=1000&&delay>0);
    if(dangerous&&c.previousDelay)assert.ok(delay>c.previousDelay||delay===1000);
    if(dangerous)c.previousDelay=delay;
    end=m.survey.campaignAfter;
  }
});

for(const original of ['lost','abandoned','captured'])test('friendly survey and transit survive original home '+original,()=>{
  const {h,m,rooms,scout}=region(),former=rooms[0].room,home=rooms[1].room,target='E23S41';
  former.controller.my=false;delete h.Game.spawns[rooms[0].spawn.name];
  former.controller.owner=original==='captured'?{username:'Opponent'}:undefined;
  m.intel[former.name].owner=former.controller.owner?.username;
  if(original==='lost')delete h.Game.rooms[former.name];
  corridors(h,[[home.name,target],[former.name,home.name]]);
  m.intel[target]={kind:'controller',reservation:'test',reservationUntil:9999,lastSeen:0};
  const c=scout(home,'orphan');c.memory.home=former.name;
  assert.ok(h.load('operations.survey').distances(m,[home.name])[target]);
  assert.equal(h.load('reporting.survey').report().rooms.find(r=>r.name===target).reachable,true);
  assert.ok(h.load('movement.remote').route(home.name,target,m,former.name,true));
  if(original==='captured')assert.equal(h.load('movement.remote').route(home.name,former.name,m,former.name,true),null);
});

test('serviceable components get slots independently even within the same sector; skip an ineligible frontier',()=>{
  const {h,m,rooms}=region(),a=rooms[0].room,b=rooms[5].room,d=rooms[8].room;
  corridors(h,[[a.name,'E21S40'],[a.name,'E21S43'],[b.name,'E24S43'],[d.name,'E29S48'],['E29S48','E29S49']]);
  d.energyCapacityAvailable=300;
  const slots=h.load('operations.survey').plan(m).slots;
  assert.ok(slots.length<=4);assert.deepEqual(new Set(slots.map(s=>s.home)),new Set([a.name,b.name]));
});

test('specialization and two viable generalists are required for routine sponsorship',()=>{
  const {h,m,rooms}=region(),a=rooms[0].room,b=rooms[1].room;
  corridors(h,[[a.name,b.name],[b.name,'E23S41']]);
  a.energyCapacityAvailable=500;b.energyCapacityAvailable=550;
  const s=h.load('operations.survey');assert.deepEqual([...s.plan(m).slots.map(v=>v.home)],[b.name]);
  h.Game.creeps[b.name+'-local-1'].ticksToLive=2;
  assert.equal(s.plan(m).slots.length,0);
  const staffing=h.addWorker(a,'specialist');staffing.memory.role='miner';
  assert.deepEqual([...s.plan(m).slots.map(v=>v.home)],[a.name]);
});

test('campaign-only scout is independently funded by one slot and suppressed with other vision or a pending scout',()=>{
  const {h,m,rooms,request,scout}=region(),a=rooms[0].room,n='E23S41';
  corridors(h,[[a.name,n]]);m.intel[n]={kind:'controller',lastSeen:-2000,owner:'enemy'};
  m.campaign={home:a.name,recon:n,phase:'survey'};
  assert.equal(request(a)?.role,'scout');
  const s=h.load('operations.survey');s.accepted(m,'new',a.name);assert.equal(request(a),null);
  h.Game.time+=30;h.Game.rooms[n]={name:n};assert.equal(request(a),null);delete h.Game.rooms[n];
  m.intel[n].lastSeen=h.Game.time;assert.equal(s.plan(m).slots.length,0);
  h.Game.time+=30;const c=scout(a,'enroute');s.choose(c,m);assert.equal(c.memory.targetRoom,n);
  assert.equal(request(a),null);
});

test('stranded survivor behind an interrupted route yields one replacement only after grace and recovers',()=>{
  const {h,m,rooms,request,scout}=region(),a=rooms[0].room,n='E23S41',bridge='E24S41',far='E25S41';
  corridors(h,[[a.name,n],[n,bridge],[bridge,far]]);
  const c=scout(a,'orphan');c.room={name:far};c.pos=position(24,24,far);c.memory.home='E29S49';
  m.intel[bridge]={kind:'controller',lastSeen:1,unsafeUntil:1000};
  const s=h.load('operations.survey');for(let i=0;i<4;i++){h.Game.time=10+i*25;s.wants(a.name,m);}
  assert.equal(request(a)?.role,'scout');
  s.accepted(m,'replacement',a.name);assert.equal(request(a),null);
  h.reset();h.Game.time++;assert.equal(request(a),null);
  h.Game.time=1001;assert.ok(h.load('operations.survey').roster(h.Memory.enclave).has(c.name));
  assert.equal(request(a),null);
});

for(const [direction,dx,dy] of [['east',1,0],['west',-1,0],['north',0,-1],['south',0,1]]){
  for(const inbound of [false,true])test(direction+' '+(inbound?'inbound':'outbound')+' exit loop uses actual crossing and goal after reset',()=>{
    const {h,m,rooms,scout}=region(),room=rooms[5].room,c=scout(room,'edge'),policy=h.load('territory.policy');
    const {x,y}=policy.coordinates(room.name),n=policy.roomName(x+dx,y+dy);
    const other=policy.roomName(x+dy,y+dx);
    corridors(h,[[room.name,n],[room.name,other]]);let state=m;
    const tick=(name,p)=>{c.room={name};c.pos=position(dx?p:25,dy?p:25,name);h.Game.time++;h.load('operations.survey').progress(c,state);};
    if(inbound)tick(n,25);
    c.memory.targetRoom=inbound?room.name:n;
    c.memory.task=inbound?'SCOUT_OTHER':'SCOUT_ENTER';
    c.memory.moveGoal={roomName:inbound?room.name:n,tick:h.Game.time};
    const border=dx+dy>0?49:0,inside=dx+dy>0?48:1;
    const pair=inbound?[border,inside]:[inside,border];
    for(const [i,p] of [...pair,...pair,...pair].entries()){
      if(i===3){h.reset();state=h.Memory.enclave;}
      tick(room.name,p);
    }
    const edge=inbound?n+'/'+room.name:room.name+'/'+n;
    assert.deepEqual(Object.keys(state.survey.edges),[]);
    assert.ok(c.memory.scoutBlockedExits[edge]>h.Game.time);
    assert.equal(c.memory.scoutBlockedExits[inbound?room.name+'/'+n:n+'/'+room.name],undefined);
    const survey=h.load('operations.survey');survey.choose(c,state);
    if(!inbound)assert.equal(c.memory.targetRoom,other);
    const next=c.memory.targetRoom;assert.ok(next&&survey.distances(state,[room.name],c.memory.scoutBlockedExits)[next]);
    c.room=room;h.context.PathFinder.search=(origin,goal)=>({incomplete:false,path:[position(25,24,goal.pos.roomName)]});
    assert.equal(h.load('movement.remote').travel(c,next,state,true),h.constants.OK);
    assert.equal(c.calls.at(-1).path.at(-1).roomName,next);
  });
}

test('campaign probes retry a transient armed objective before civilian expiry, with core and transit safety intact',()=>{
  const {h,m,rooms,scout}=region(),a=rooms[0].room,n='E23S41',c=scout(a,'probe'),s=h.load('operations.survey');
  m.campaign={home:a.name,recon:n,phase:'survey'};corridors(h,[[a.name,n]]);
  m.intel[n]={kind:'controller',owner:'enemy',lastSeen:100,unsafeUntil:1600,hostiles:[{attack:1,parts:{attack:1}}]};
  h.Game.time=110;s.choose(c,m);assert.notEqual(c.memory.targetRoom,n);
  h.Game.time=400;s.choose(c,m);assert.equal(c.memory.targetRoom,n);
  assert.equal(h.load('movement.remote').route(a.name,n,m,a.name,true),null);
  s.release(c,m);m.intel[n].npc=true;h.Game.time+=30;s.choose(c,m);assert.notEqual(c.memory.targetRoom,n);
});

test('adjacent scout with short travel can service a due local refresh before crossing the block for ordinary work',()=>{
  const {h,m,rooms,scout}=region(),home=rooms[0].room,c=scout(home,'near');
  h.Game.time=5000;for(const n of h.load('territory.policy').rooms(m.block))m.intel[n]={...m.intel[n],kind:'controller',lastSeen:5000};
  m.intel.E23S41.lastSeen=4760;m.intel.E29S45.lastSeen=3300;
  h.load('operations.survey').choose(c,m);assert.equal(c.memory.targetRoom,'E23S41');
});

test('productive interrupted route gets a preventive revisit while the restored mine still reports ACTIVE',()=>{
  const {h,m,rooms,scout}=region(),a=rooms[0].room,c=scout(a,'restore'),n='E23S43';
  h.Game.time=5000;
  for(const room of h.load('territory.policy').rooms(m.block))m.intel[room]={...m.intel[room],kind:'controller',lastSeen:5000};
  m.intel[n].lastSeen=4650;
  m.colonies[a.name].expansion.remotes=[{room:n,delivered:1000,reason:'ACTIVE'}];
  h.load('operations.survey').choose(c,m);assert.equal(c.memory.targetRoom,n);
});

test('a dead campaign probe backs off across reset and existing outside vision cancels a cached spawn request',()=>{
  const {h,m,rooms,scout,request}=region(),a=rooms[0].room,n='E23S41';
  corridors(h,[[a.name,n]]);m.intel[n]={kind:'controller',lastSeen:-2000,owner:'enemy'};
  m.campaign={home:a.name,recon:n,phase:'survey'};
  assert.equal(request(a)?.role,'scout');
  h.Game.rooms[n]={name:n};h.Game.time++;assert.equal(request(a),null);delete h.Game.rooms[n];
  const c=scout(a,'lost');h.load('operations.survey').claim(c,m,n,'campaign');
  delete h.Game.creeps.lost;h.reset();h.Game.time++;
  const state=h.Memory.enclave;h.load('operations.survey').clean(state);
  assert.ok(state.survey.campaignAfter>=h.Game.time+100);
});

test('five disconnected sponsored regions receive repeated service with four routine slots',()=>{
  const {h,m,rooms}=region(),s=h.load('operations.survey');
  const links=[[rooms[0].room.name,'E21S43'],[rooms[5].room.name,'E24S43'],[rooms[6].room.name,'E29S42'],
    [rooms[7].room.name,'E22S49'],[rooms[8].room.name,'E29S48']];
  corridors(h,links);
  const visits=new Map();
  for(let pass=0;pass<8;pass++){
    h.Game.time+=1500;
    const slots=s.plan(m).slots;assert.equal(slots.length,4);
    for(const slot of slots){const n=links.find(([a])=>a===slot.home)[1];visits.set(n,(visits.get(n)||0)+1);m.intel[n]={kind:'controller',lastSeen:h.Game.time};}
  }
  assert.ok(links.every(([,n])=>visits.get(n)>=2));
});

test('a genuine through crossing and an intentional retreat do not cool an approach',()=>{
  const {h,m,rooms,scout}=region(),c=scout(rooms[0].room,'transit'),s=h.load('operations.survey');
  for(const [i,room] of [rooms[0].room,rooms[1].room,rooms[4].room,rooms[1].room,rooms[4].room].entries()){
    c.room=room;c.pos=position(0,24,room.name);h.Game.time++;c.memory.task=i>=3?'SCOUT_RETREAT':'SCOUT_GO';s.progress(c,m);
  }
  assert.equal(m.survey?.loops||0,0);
});

test('a scout at a living isolated sponsor without serviceable work cannot hold another component hostage',()=>{
  const {h,m,rooms,scout,request}=region(),a=rooms[0].room,b=rooms[5].room;
  corridors(h,[[b.name,'E24S43']]);scout(a,'island');
  h.Game.time=10;assert.equal(request(b),null);
  h.Game.time=80;assert.equal(request(b)?.role,'scout');
});

test('a scout retreats from armed danger in another owned room',()=>{
  const {h,m,rooms,scout}=region(),c=scout(rooms[0].room,'transit'),other=rooms[1].room;
  c.room=other;c.pos=position(25,25,other.name);
  m.intel[other.name].unsafeUntil=h.Game.time+1500;
  h.load('operations.scout').run(c,m);assert.equal(c.memory.task,'SCOUT_RETREAT');
});

test('a private one-way blockage cannot make an isolated scout count as a usable replacement',()=>{
  const {h,m,rooms,scout,request}=region(),a=rooms[0].room,b='E23S41',c=scout(a,'trapped');
  corridors(h,[[a.name,b],[a.name,'E21S43']]);
  c.room={name:b};c.pos=position(24,24,b);
  c.memory.scoutBlockedExits={[b+'/'+a.name]:999};
  h.Game.time=10;assert.equal(request(a),null);
  h.Game.time=80;assert.equal(request(a)?.role,'scout');
});

test('an orphan that can reach the only campaign can fill its sponsor slot after home loss',()=>{
  const {h,m,rooms,scout,request}=region(),a=rooms[1].room,n='E23S41',c=scout(a,'orphan');
  corridors(h,[[a.name,n]]);m.intel[n]={kind:'controller',lastSeen:-1000,owner:'opponent'};
  m.campaign={home:a.name,recon:n,phase:'survey'};
  c.memory.home='E29S49';
  assert.equal(request(a),null);
  h.load('operations.scout').run(c,m);assert.equal(c.memory.targetRoom,n);
  assert.equal(request(a),null);
});

test('identity falls back to current owned spawn and creep after loss of every visible owned controller',()=>{
  const {h,rooms,m}=region();
  for(const {room,spawn} of rooms){room.controller.my=false;spawn.owner={username:'test'};}
  const intel=h.load('territory.intel');m.intel[m.home].owner='captor';assert.equal(intel.username(),'test');
  for(const k of Object.keys(h.Game.spawns))delete h.Game.spawns[k];
  const owned=Object.values(h.Game.creeps)[0];owned.my=true;owned.owner={username:'test'};assert.equal(intel.username(),'test');
});

test('a stranded scout with the original sponsor cannot suppress a funded stale-mine scout',()=>{
  // A single east exit to E23S41 must start in E22S41.
  const {h,m,rooms,scout,request}=region(),a=rooms[1].room,c=scout(a,'absent'),n='E23S41';
  corridors(h,[[a.name,n]]);c.room={name:'E29S49'};c.pos=position(20,20,c.room.name);
  m.colonies[a.name].expansion.remotes=[{room:n,reason:'STALE_INTEL',delivered:100}];
  h.Game.time=10;request(a);h.Game.time=80;const wanted=request(a);
  assert.equal(wanted?.reason,'RESTORE_MINE_VISION');assert.equal(wanted.targetRoom,n);
  h.load('operations.survey').accepted(m,'replacement',a.name,n);assert.equal(request(a),null);
});

test('campaign reconnaissance abandons an unseen objective newly recorded as a core while en route',()=>{
  const {h,m,rooms,scout}=region(),a=rooms[0].room,c=scout(a,'enroute'),n='E23S41';
  m.campaign={home:a.name,recon:n,phase:'survey'};
  h.Game.time=25;m.intel[n]={kind:'controller',npc:true,lastSeen:24};h.load('operations.survey').claim(c,m,n,'campaign');
  h.load('operations.scout').run(c,m);assert.notEqual(c.memory.task,'CAMPAIGN_RECON');assert.equal(c.calls.length,0);
});

test('persistent higher-priority local requests hand a reachable slot to another sponsor and release it after recovery',()=>{
  const {h,m,rooms}=region(),a=rooms[0].room,b=rooms[1].room,n='E23S41';
  corridors(h,[[a.name,b.name],[b.name,n]]);
  const spawn=h.load('economy.spawn'),production=h.load('economy.production'),survey=h.load('operations.survey');
  h.load('economy.demand').plan=()=>({specialized:true,sources:[],workerWork:2});
  for(const name of ['defense.dispatch','colony.relief','expansion.bootstrap','operations.pressure','expansion.mission','operations.keeper','operations.campaign','operations.salvage','operations.passage','industry.local'])
    h.load(name).request=()=>null;
  let busy=true;
  production.request=()=>busy?{role:'miner',body:['move'],priority:2,reason:'LOCAL_REPLACEMENT'}:null;
  const run=()=>spawn.run(h.load('colony.snapshot').create(a),m,m.colonies[a.name]);
  h.Game.time=50;run();assert.equal(rooms[0].spawn.calls.at(-1).opts.memory.role,'miner');
  h.Game.time=125;run();assert.equal(rooms[0].spawn.calls.at(-1).opts.memory.role,'miner');
  assert.deepEqual([...survey.plan(m).slots.map(s=>s.home)],[b.name]);
  busy=false;h.Game.time++;run();assert.deepEqual([...survey.plan(m).slots.map(s=>s.home)],[a.name]);
});

function campaignRoster(sharedSponsor=false){
  const {h,m,scout,rooms,request}=region(),survey=()=>h.load('operations.survey'),memory=()=>h.Memory.enclave;
  const routine=[...survey().plan(m).slots.map(slot=>slot.home)];
  assert.equal(new Set(routine).size,4);
  const missing=routine[3],home=sharedSponsor?missing:rooms.find(r=>!routine.includes(r.room.name)).room.name;
  const target='E23S41';
  m.campaign={home,recon:target,phase:'survey'};
  m.intel[target]={owner:'Opponent',kind:'controller',lastSeen:-1000};
  for(const name of routine.slice(0,3))scout(h.Game.rooms[name],'routine-'+name);
  const probe=scout(h.Game.rooms[home],'probe');
  assert.equal(survey().schedule(m).slots.length,5);
  const claim=()=>survey().claim(probe,memory(),target,'campaign');
  const wants=n=>survey().wants(n,memory());
  const reset=()=>{const search=h.context.PathFinder.search;h.reset();h.context.PathFinder.search=search;h.Game.time++;};
  return {h,home,missing,routine,target,probe,claim,scout,wants,reset,survey,memory,request};
}

for(const shared of [false,true])test('campaign lease preserves the fourth routine purchase with '+(shared?'a shared':'a separate')+' sponsor',()=>{
  const w=campaignRoster(shared),{h,missing,home}=w;
  assert.ok(w.claim());
  for(const reset of [false,true]){
    if(reset)w.reset();
    assert.ok(w.wants(missing));
    assert.equal(w.request(h.Game.rooms[missing])?.role,'scout');
    if(!shared)assert.equal(w.wants(home),false);
  }
  w.survey().accepted(w.memory(),'fourth',missing);
  assert.equal(w.wants(missing),false);assert.equal(w.wants(home),false);
  w.reset();
  const spawn=Object.values(h.Game.spawns).find(s=>s.room.name===missing);
  spawn.spawning={name:'fourth'};h.Memory.creeps.fourth={home:missing,role:'scout'};
  assert.equal(w.survey().roster(w.memory()).size,5);assert.equal(w.wants(missing),false);
  const c=w.scout(h.Game.rooms[missing],'fourth');c.spawning=true;
  assert.equal(w.wants(missing),false);
  c.spawning=false;spawn.spawning=null;
  assert.equal(w.survey().roster(w.memory()).size,5);
  assert.ok(w.routine.every(n=>!w.wants(n)));assert.equal(w.wants(home),false);
});

for(const full of [false,true])for(const end of ['completion','cancellation','expiration'])
  test('campaign '+end+' reconciles '+(full?'fully':'partially')+' staffed routine slots across reset',()=>{
    const w=campaignRoster(),{h,probe,missing,home,target}=w;
    if(full)w.scout(h.Game.rooms[missing],'fourth');
    assert.ok(w.claim());assert.equal(w.wants(missing),!full);
    if(end==='expiration')delete h.Game.creeps[probe.name];
    else if(end==='completion')w.memory().intel[target].lastSeen=++h.Game.time;
    else w.memory().campaign.phase='recovery';
    if(end!=='expiration')h.load('operations.scout').run(probe,w.memory());
    w.reset();const m=w.memory();w.survey().clean(m);
    assert.notEqual(m.survey.leases[target]?.kind,'campaign');assert.equal(w.wants(home),false);
    // A surviving scout returns to the routine roster. Death leaves an actual vacancy.
    assert.equal(w.wants(missing),!full&&end==='expiration');
    if(end==='expiration'){
      const retry=m.survey.campaignAfter;assert.ok(retry>h.Game.time);
      h.Game.time=retry+26;assert.ok(w.wants(home));
      w.survey().accepted(m,'next-probe',home);assert.equal(w.wants(home),false);
    }
  });

for(const stage of ['retiring','stranded'])test('a '+stage+' campaign lease permits a single replacement and preserves routine headroom',()=>{
  const w=campaignRoster(),{h,probe,home,missing}=w;
  assert.ok(w.claim());
  if(stage==='retiring')probe.ticksToLive=75;
  else{
    const exits=h.Game.map.describeExits,isolated='E29S49';
    h.Game.map.describeExits=n=>n===isolated?{}:Object.fromEntries(Object.entries(exits(n)).filter(([,v])=>v!==isolated));
    probe.room={name:isolated};probe.pos=position(25,25,isolated);w.reset();
    assert.equal(w.wants(home),false);h.Game.time+=51;
  }
  assert.equal(w.survey().roster(w.memory()).has(probe.name),false);
  assert.ok(w.wants(missing));assert.ok(w.wants(home));
  w.survey().accepted(w.memory(),'next-probe',home);
  assert.equal(w.wants(home),false);assert.ok(w.wants(missing));
  w.survey().accepted(w.memory(),'fourth',missing);
  assert.equal(w.wants(missing),false);assert.equal(w.wants(home),false);
});

for(const [corner,dx,dy] of [['NW',-1,-1],['NE',1,-1],['SW',-1,1],['SE',1,1]]){
  for(const vertical of [false,true])for(const inbound of [false,true]){
    const direction=vertical?(dy<0?'north':'south'):(dx<0?'west':'east');
    test(corner+' corner '+direction+' '+(inbound?'inbound':'outbound')+' loop preserves both perpendicular approaches',()=>{
      const {h,rooms,scout}=region(),policy=h.load('territory.policy'),room=rooms[5].room;
      const {x,y}=policy.coordinates(room.name),eastWest=policy.roomName(x+dx,y),northSouth=policy.roomName(x,y+dy);
      const neighbor=vertical?northSouth:eastWest,alternate=vertical?eastWest:northSouth;
      corridors(h,[[room.name,neighbor],[room.name,alternate]]);
      const c=scout(room,'corner-scout'),survey=()=>h.load('operations.survey');
      const track=(name,x,y)=>{c.room={name};c.pos=position(x,y,name);h.Game.time++;survey().progress(c,h.Memory.enclave);};
      const edgeX=dx<0?0:49,edgeY=dy<0?0:49,insideX=edgeX-dx,insideY=edgeY-dy;
      if(inbound)track(neighbor,25,25);
      c.memory.targetRoom=inbound?room.name:neighbor;c.memory.moveGoal={roomName:c.memory.targetRoom,tick:h.Game.time};
      c.memory.task=inbound?'SCOUT_OTHER':'SCOUT_ENTER';
      for(let i=0;i<6;i++){
        if(i===3)h.reset();
        const border=Boolean(i%2)!==inbound;
        track(room.name,!vertical&&border?edgeX:insideX,vertical&&border?edgeY:insideY);
      }
      const m=h.Memory.enclave,blocked=inbound?neighbor+'/'+room.name:room.name+'/'+neighbor;
      assert.deepEqual(Object.keys(m.survey.edges),[]);
      assert.ok(c.memory.scoutBlockedExits[blocked]>h.Game.time);assert.deepEqual(Object.keys(c.memory.scoutBlockedExits),[blocked]);
      assert.equal(m.survey.loops,1);
      m.intel[neighbor]={kind:'controller',lastSeen:h.Game.time};
      survey().choose(c,m);assert.equal(c.memory.targetRoom,alternate);
      c.room=room;h.context.PathFinder.search=(_origin,goal)=>({incomplete:false,path:[position(25,24,goal.pos.roomName)]});
      assert.equal(h.load('movement.remote').travel(c,alternate,m,true),h.constants.OK);
      assert.equal(c.calls.at(-1).path.at(-1).roomName,alternate);
    });
  }
}

test('a viable probe already beyond a blocked approach occupies only the campaign slot after replanning',()=>{
  const w=campaignRoster(),{h,home,missing,target,probe}=w;
  assert.ok(w.claim());
  probe.room=h.Game.rooms[w.routine[0]];probe.pos=position(25,25,probe.room.name);
  const search=h.context.PathFinder.search;
  h.context.PathFinder.search=(pos,...rest)=>pos.roomName===home?{incomplete:true,path:[]}:search(pos,...rest);
  h.Game.time+=26;
  assert.equal(w.survey().schedule(w.memory()).slots.filter(s=>s.campaign).length,0);
  assert.equal(w.memory().survey.leases[target].scout,probe.name);
  assert.ok(w.wants(missing));assert.equal(w.wants(home),false);
});

test('a routine lease observing the campaign objective does not create another campaign purchase',()=>{
  const w=campaignRoster(),{home,missing,target,probe}=w;
  assert.ok(w.survey().claim(probe,w.memory(),target,'routine'));
  assert.equal(w.wants(home),false);assert.equal(w.wants(missing),false);
});

test('a live campaign probe returning through another sponsor is counted against its campaign',()=>{
  const w=campaignRoster(),{h,probe,missing,home}=w;
  assert.ok(w.claim());probe.memory.home=missing;probe.room=h.Game.rooms[missing];
  probe.pos=position(25,25,missing);w.reset();
  assert.equal(w.survey().roster(w.memory()).get(probe.name),missing);
  assert.ok(w.wants(missing));assert.equal(w.wants(home),false);
});

for(const mode of ['outbound','arrival','unknown','retreat','transit'])test('diagonal corner motion respects '+mode+' evidence',()=>{
  const {h,m,rooms,scout}=region(),room=rooms[5].room,south='E24S45',west='E23S44';
  corridors(h,[[room.name,south],[room.name,west]]);
  const s=h.load('operations.survey'),c=scout(room,'diagonal');
  const step=(name,x,y)=>{c.pos=position(x,y,name);h.Game.time++;s.progress(c,m);};
  if(mode==='arrival')step(south,1,0);
  if(mode==='outbound'||mode==='retreat'){
    c.memory.targetRoom=south;c.memory.moveGoal={roomName:south,tick:h.Game.time};
  }
  if(mode==='retreat')c.memory.task='SCOUT_RETREAT';
  const path=mode==='transit'?[[1,48],[0,49],[1,48],[2,47],[3,46]]:[[1,48],[0,49],[1,48],[0,49],[1,48],[0,49]];
  for(const [x,y] of path)step(room.name,x,y);
  const expected=mode==='arrival'?[south+'/'+room.name]:mode==='outbound'?[room.name+'/'+south]:[];
  assert.deepEqual(Object.keys(m.survey?.edges||{}),[]);
  assert.deepEqual(Object.keys(c.memory.scoutBlockedExits||{}),expected);
});

for(const [shared,local] of [[180,120],[120,180]]){
  test('roster waits for the later return deadline before scout cleanup '+shared+'/'+local,()=>{
    const {h,m,rooms,scout}=region(),a=rooms[0].room,b='E23S41',c=scout(a,'delayed');
    corridors(h,[[a.name,b],[a.name,'E21S43']]);
    c.room={name:b};c.pos=position(24,24,b);
    const edge=b+'/'+a.name;
    h.Game.time=70;
    const survey=h.load('operations.survey');
    survey.registry(m).edges[edge]=shared;
    c.memory.scoutBlockedExits={[edge]:local};
    survey.roster(m);
    assert.equal(c.memory.surveyStrandedSince,70);
    h.Game.time=170;h.reset();
    const service=h.load('operations.survey'),state=h.Memory.enclave;
    assert.equal(service.roster(state).has(c.name),false,'an expired deadline must not hide a live one');
    assert.equal(service.choose(c,state).paths[a.name],undefined);
    assert.equal(h.load('movement.remote').travel(c,a.name,state,true),h.constants.ERR_NO_PATH);
    h.Game.time=180;
    assert.equal(service.roster(state).get(c.name),a.name,'cached sponsor must refresh on expiry');
    assert.equal(state.survey.edges[edge],shared>170?shared:undefined);
    assert.equal(c.memory.scoutBlockedExits[edge],local);
  });
}

test('a frontier burst yields an overdue refresh, then resumes discovery',()=>{
  const {h,m,rooms,scout}=region(),c=scout(rooms[0].room,'survey');
  const survey=h.load('operations.survey');
  h.Game.time=5000;m.intel.E23S41={kind:'controller',lastSeen:1};
  for(let i=0;i<5;i++){
    survey.choose(c,m);
    assert.equal(c.memory.targetRoom==='E23S41',i===3);
    survey.release(c,m);h.Game.time++;
  }
});
