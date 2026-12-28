'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness,position}=require('./harness');
const home='E41S13',foreign='E42S13',far='E43S13',edge=home+'/'+foreign;
function setup(){
  const h=harness(),a=h.addRoom(home,{level:4}),b=h.addRoom(foreign),d=h.addRoom(far);
  h.Game.time=100;
  for(const r of [b,d]){
    delete h.Game.spawns[r.spawn.name];r.controller.my=false;delete r.controller.owner;
    r.objects[h.constants.FIND_STRUCTURES]=[];
  }
  b.controller.reservation={username:'other',ticksToEnd:1000};
  h.Game.map.describeExits=n=>n===home?{3:foreign}:n===foreign?{7:home,3:far}:{7:foreign};
  h.Game.map.findRoute=(from,to,{routeCallback})=>{
    const next=from===foreign?to:foreign;
    if(routeCallback(next,from)===Infinity||next!==to&&routeCallback(to,next)===Infinity)return -2;
    const exit=to===home?7:3;
    return next===to?[{room:next,exit}]:[{room:next,exit},{room:to,exit}];
  };
  const state=()=>h.Memory.enclave;
  h.load('core.memory').initialize();
  const see=()=>h.load('territory.intel').observe(b.room,state());
  for(const r of [a,b,d])h.load('territory.intel').observe(r.room,state());
  const c=h.addWorker(a.room,'probe');c.memory.role='scout';c.hits=c.hitsMax=100;
  c.pos=position(48,21,home);
  const route=scout=>h.load('movement.remote').route(home,far,state(),home,scout,state().survey?.edges);
  const run=()=>h.load('operations.scout').run(c,state());
  const enter=()=>{
    h.load('operations.survey').progress(c,state());
    c.room=b.room;c.pos=position(0,21,foreign);
    h.Game.time++;see();run();
  };
  const enemy=(x,y,part='attack')=>{
    const e={id:'opponent',pos:position(x,y,foreign),owner:{username:'other'},body:[{type:'move',hits:100},{type:part,hits:100}]};
    b.objects[h.constants.FIND_HOSTILE_CREEPS]=[e];return e;
  };
  return {h,a,b,c,state,see,route,run,enter,enemy};
}
for(const owned of [false,true])test('harmless foreign transit is scout only, owned='+owned,()=>{
  const {h,b,c,state,see,route,enter,enemy}=setup();
  if(owned){delete b.controller.reservation;b.controller.owner={username:'other'};}
  enemy(1,21,'work');see();
  assert.equal(route(true)?.length,2);
  assert.equal(route(false),null);
  assert.equal(h.load('territory.intel').safe(state().intel[foreign],'test'),false);
  assert.equal(h.load('operations.survey').distances(state(),[home])[far],2);
  enter();
  assert.equal(c.memory.task,'SCOUT_ENTER');
  assert.equal(state().survey.edges[edge],undefined);
  assert.equal(state().campaign,undefined);
});

test('a tower closes a previously cached route and observed deactivation allows a scout to return',()=>{
  const {h,b,route,see}=setup();
  b.controller.owner={username:'other'};delete b.controller.reservation;see();
  assert.equal(route(true)?.length,2);
  const tower={structureType:'tower',pos:position(10,10,foreign),store:{energy:10},isActive:()=>true};
  b.objects[h.constants.FIND_STRUCTURES].push(tower);
  h.Game.time++;see();assert.equal(route(true),null);
  tower.isActive=()=>false;h.Game.time++;see();
  assert.equal(route(true)?.length,2);assert.equal(route(false),null);
});

test('a moving weapon invalidates a cached tile while a safe detour remains possible',()=>{
  const {h,b,c,state,enemy,see}=setup();
  c.room=b.room;c.pos=position(20,20,foreign);
  const armed=enemy(31,20,'ranged_attack');see();
  let calls=0;
  h.context.PathFinder.search=(from,goal,opts)=>{
    calls++;
    const costs=opts.roomCallback(foreign);
    assert.equal(costs.get(armed.pos.x-4,20),255);
    return {incomplete:false,path:[position(costs.get(21,20)===255?19:21,20,foreign),position(2,20,far)],ops:22};
  };
  const travel=()=>h.load('movement.remote').travel(c,far,state(),true);
  assert.equal(travel(),0);assert.equal(c.calls.at(-1).path[0].x,21);
  armed.pos=position(25,20,foreign);h.Game.time++;see();
  assert.equal(travel(),0);assert.equal(c.calls.at(-1).path[0].x,19);
  assert.equal(calls,2);
  assert.equal(h.load('territory.intel').safe(state().intel[foreign],'test'),false);
});

for(const reason of ['EXPIRED','RECYCLED','MISSING','TOWER'])test('scout disappearance after reset distinguishes '+reason,()=>{
  const {h,b,c,state,enter}=setup();
  if(reason==='EXPIRED')c.ticksToLive=1;
  enter();
  if(reason==='RECYCLED')c.memory.task='RECYCLE';
  if(reason==='TOWER'){
    const tower={id:'gun',my:false,structureType:'tower',pos:position(3,21,foreign),store:{energy:0}};
    b.objects[h.constants.FIND_STRUCTURES].push(tower);
    b.room.getEventLog=()=>[{event:h.constants.EVENT_ATTACK,objectId:tower.id,data:{targetId:c.id,damage:100}}];
  }
  delete h.Game.creeps[c.name];h.Game.time++;h.reset();
  h.load('core.memory').initialize();
  assert.equal(h.Memory.creeps[c.name],undefined);
  const s=state().survey;
  if(reason==='RECYCLED'||reason==='EXPIRED')assert.equal(s.edges[edge],undefined);
  else{
    assert.equal(s.incidents[edge].reason,reason);
    assert.ok(s.edges[edge]>h.Game.time);
    assert.equal(s.edges[foreign+'/'+home],undefined);
  }
});

test('repeated unexplained losses escalate, then a safe crossing clears the streak and leaves unrelated blocks',()=>{
  const {h,c,b,state,enter}=setup();
  enter();
  const disappear=actor=>{
    delete h.Game.creeps[actor.name];h.Game.time++;h.reset();
    h.load('core.memory').initialize();
    return state().survey.edges[edge]-h.Game.time;
  };
  const cross=name=>{
    const s=h.addWorker(h.Game.rooms[home],name);
    s.memory.role='scout';s.hits=100;
    h.load('operations.survey').progress(s,state());
    s.room=b.room;s.pos=position(0,21,foreign);h.Game.time++;
    h.load('territory.intel').observe(b.room,state());
    h.load('operations.scout').run(s,state());
    return s;
  };
  const first=disappear(c);
  // Another scout already in the room when the first one is lost.
  const peer=h.addWorker(b.room,'alreadyInside');
  peer.memory.role='scout';
  peer.memory.scoutWatch={tick:h.Game.time,id:peer.id,hits:100,room:foreign,from:home,ttl:900};
  const second=disappear(peer);
  assert.equal(second,2*first);
  assert.equal(state().survey.incidents[edge].strikes,2);
  h.Game.time=state().survey.edges[edge]-1;
  state().survey.edges[foreign+'/'+far]=h.Game.time+200;
  cross('recovered');
  assert.equal(state().survey.incidents[edge],undefined);
  assert.ok(state().survey.edges[foreign+'/'+far]>h.Game.time);
});

test('observed damage survives a reset and closes incoming travel even without a visible weapon',()=>{
  const {h,c,state,run,enter,see,route}=setup();
  enter();h.reset();h.Game.time++;
  c.pos=position(2,21,foreign);c.hits=77;see();run();
  assert.equal(state().survey.incidents[edge].reason,'DAMAGE');
  assert.equal(c.memory.task,'SCOUT_RETREAT');
  assert.equal(route(true),null);
  h.Game.time=state().survey.edges[edge];see();
  assert.equal(route(true)?.length,2);
});

test('closing ranged attacker triggers retreat, a passerby never authorizes an assault',()=>{
  const {h,c,state,run,enter,see,enemy}=setup();
  enemy(12,21,'ranged_attack');enter();
  assert.equal(c.memory.task,'SCOUT_ENTER');
  h.Game.time++;c.pos=position(1,21,foreign);
  enemy(5,21,'ranged_attack');see();
  h.context.PathFinder.search=()=>({incomplete:false,path:[position(0,21,foreign),position(49,21,home)]});
  run();
  assert.equal(c.memory.task,'SCOUT_RETREAT');
  assert.equal(c.calls.at(-1).path.at(-1).roomName,home);
  assert.equal(state().campaign,undefined);
});

test('a live threat blocking every route cannot become a wall proposal',()=>{
  const {h,c,b,enemy,see,state}=setup();
  enemy(12,21);see();
  c.room=b.room;c.pos=position(2,21,foreign);
  let proposals=0;h.load('operations.passage').propose=()=>{proposals++;};
  assert.equal(h.load('movement.remote').travel(c,far,state(),true),h.constants.ERR_BUSY);
  assert.equal(proposals,0);
  assert.equal(c.memory.moveReason,'WAIT_DANGER');
});

test('a fresh safe observation allows later transit after losing vision, while civilians remain cautious',()=>{
  const {h,b,enemy,see,route}=setup();
  enemy(12,21);see();h.Game.time++;
  assert.equal(route(true),null);
  b.objects[h.constants.FIND_HOSTILE_CREEPS]=[];see();h.Game.time++;
  assert.equal(route(true)?.length,2);assert.equal(route(false),null);
});

test('a blocked visible arrival masks its matching departure and moving away reopens it',()=>{
  const {h,c,enemy,see,state}=setup();
  const guard=enemy(1,21,'ranged_attack');see();
  let calls=0;
  h.context.PathFinder.search=(from,goal,opts)=>{
    calls++;
    const matrix=opts.roomCallback(home);
    const blocked=matrix.get(49,21)===255;
    assert.equal(blocked,guard.pos.y===21);
    assert.notEqual(matrix.get(49,35),255);
    const y=blocked?22:21;
    return {incomplete:false,path:[position(48,y,home),position(49,35,home),position(0,35,foreign)]};
  };
  const travel=()=>h.load('movement.remote').travel(c,far,state(),true);
  travel();assert.equal(calls,1);
  guard.pos=position(1,10,foreign);h.Game.time++;see();
  travel();assert.equal(calls,2);
});

test('a directed loss forces a safe alternate route until expiry',()=>{
  const {h,c,enter,state,route,see}=setup();
  const branch=['E41S14','E42S14','E43S14',far];
  h.Game.map.findRoute=(from,to,{routeCallback})=>{
    const direct=routeCallback(foreign,home)<Infinity;
    return (direct?[foreign,far]:branch).map((room,i)=>({room,exit:direct?3:[5,3,3,1][i]}));
  };
  assert.deepEqual(route(true).map(s=>s.room),[foreign,far]);
  enter();delete h.Game.creeps[c.name];h.Game.time++;h.reset();
  h.load('core.memory').initialize();
  assert.deepEqual(route(true).map(s=>s.room),branch);
  h.Game.time=state().survey.edges[edge];see();
  assert.deepEqual(route(true).map(s=>s.room),[foreign,far]);
  assert.equal(route(false),null);
});

test('damage evidence ages out and an observation gap cannot turn a stale record into a new death',()=>{
  const {h,state,enter,c,see}=setup();enter();
  delete h.Game.creeps[c.name];h.Game.time+=5;h.reset();h.load('core.memory').initialize();
  assert.equal(state().survey.edges[edge],undefined);
  state().survey.incidents={[edge]:{tick:1,until:125,reason:'MISSING',strikes:1}};
  state().intel[foreign].scoutIncident=state().survey.incidents[edge];
  h.Game.time+=h.load('core.config').intervals.scoutEvidence;
  see();h.load('operations.survey').clean(state());
  assert.equal(state().intel[foreign].scoutIncident,undefined);
  assert.equal(state().survey.incidents[edge],undefined);
});

test('a tower without campaign evidence closes the room even without an owner or armed creeps',()=>{
  const {h,b,see,state,route}=setup();
  b.objects[h.constants.FIND_STRUCTURES].push({structureType:'tower',my:false,store:{energy:10},
    pos:position(4,21,foreign),isActive:()=>true});
  see();
  assert.equal(state().intel[foreign].campaignSurvey,undefined);
  assert.equal(route(true),null);
});

test('damage with no known crossing is reported without closing unrelated approaches',()=>{
  const {h,b,c,run,route,state}=setup();
  c.room=b.room;c.pos=position(23,21,foreign);
  run();h.Game.time++;c.hits=25;run();
  assert.equal(state().intel[foreign].scoutIncident.reason,'DAMAGE');
  assert.equal(route(true)?.length,2);
  assert.deepEqual(Object.keys(state().survey.edges),[]);
});

test('foreign transit leaves the eligibility predicate used for growth and mine recovery conservative',()=>{
  const {h,state,route}=setup();
  assert.equal(route(true)?.length,2);
  assert.equal(h.load('territory.intel').scoutDestination(state().intel[foreign],'test'),false);
});

test('a room incident expires without another observation, including across reset',()=>{
  const {h,c,state,enter,run}=setup();
  enter();h.Game.time++;c.hits=77;run();
  assert.ok(state().intel[foreign].scoutIncident);
  delete h.Game.rooms[foreign];h.reset();h.Game.time+=h.load('core.config').intervals.scoutEvidence;
  const report=h.load('reporting.survey').report();
  assert.equal(report.rooms.find(r=>r.name===foreign).incident,undefined);
  assert.equal(report.incidents[edge],undefined);
  h.load('operations.survey').clean(state());
  assert.equal(state().intel[foreign].scoutIncident,undefined);
  assert.equal(state().survey.incidents[edge],undefined);
});

test('campaign reconnaissance honors the same tower closure even before departure',()=>{
  const {h,b,c,state,see}=setup();
  const tower={structureType:'tower',my:false,store:{energy:10},pos:position(4,21,foreign),isActive:()=>true};
  b.objects[h.constants.FIND_STRUCTURES].push(tower);
  see();
  let searches=0;
  h.context.PathFinder.search=()=>{searches++;return {incomplete:false,path:[position(0,21,foreign)]};};
  const probe=()=>h.load('operations.survey').reconPath(c.pos,state(),home,foreign);
  assert.equal(probe(),null);assert.equal(searches,0);
  tower.store.energy=0;h.Game.time++;see();
  assert.ok(probe());assert.equal(searches,1);
});

test('a campaign path masks the home side of a threatened crossing',()=>{
  const {h,c,state,see,enemy}=setup();
  enemy(2,21,'ranged_attack');see();
  h.context.PathFinder.search=(from,goal,opts)=>{
    const matrix=opts.roomCallback(home);
    assert.equal(matrix.get(49,21),255);
    assert.notEqual(matrix.get(49,31),255);
    return {incomplete:false,path:[position(0,31,foreign)]};
  };
  assert.ok(h.load('operations.survey').reconPath(c.pos,state(),home,foreign));
  h.context.PathFinder.search=()=>({incomplete:false,path:[position(0,21,foreign)]});
  assert.equal(h.load('operations.survey').reconPath(c.pos,state(),home,foreign),null);
});
