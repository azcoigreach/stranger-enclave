'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, position, store } = require('./harness');

function setup(first = 'hauler') {
  const h = harness(), {room, objects, spawn} = h.addRoom('E44S18', { level: 3 });
  const [source, other] = objects[h.constants.FIND_SOURCES];
  objects[h.constants.FIND_SOURCES] = [source];
  const at = (x,y) => position(x,y,room.name);
  source.pos = at(9,29);
  room.energyCapacityAvailable = 550;
  room.getTerrain = () => ({get: (x,y) => Number(source.pos.getRangeTo(x,y) <= 1 && !(x === 10 && y === 30))});
  function add(name,role,x,y) {
    const c = h.addWorker(room,name);
    c.pos = at(x,y);
    Object.assign(c.memory,{sourceId:source.id,role});
    c.body = (role === 'miner' ? ['work','work','work','work','move'] : ['carry','move']).map(type=>({type,hits:100}));
    if (role === 'miner') c.store = store(0,0);
    return c;
  }
  const miner = add(first === 'miner' ? 'a' : 'z','miner',11,29);
  const haul = add(first === 'hauler' ? 'a' : 'z','hauler',10,30);
  miner.memory.task = 'WAIT_MINING_SLOT';
  haul.memory.task = 'WAIT_MINER_OUTPUT';
  const run = () => {
    for (const c of Object.values(h.Game.creeps)) c.calls = [];
    const colony = h.load('colony.snapshot').create(room);
    const reservations = new Map(), block = h.load('territory.policy').blockFor(room.name);
    for (const c of colony.workers) h.load('economy.worker').run(c,colony,block,reservations);
    return colony;
  };
  return {h, room, objects, spawn, source, other, miner, haul, add, at, run};
}

for (const first of ['miner','hauler']) test('only slot recovered and harvested by tick three, '+first+' first', () => {
  const {h, room, miner, haul, source, run} = setup(first);
  const slots = h.load('economy.mining').slots(h.load('colony.snapshot').create(room));
  assert.equal(JSON.stringify(slots.get(source.id)), '[{"x":10,"y":30}]');
  for (let tick = 1; tick <= 3; tick++) {
    run();
    if (miner.calls.some(c => c.action === 'harvest' && c.target === source)) {
      assert.equal(miner.pos.getRangeTo(10,30),0);
      assert.equal(miner.memory.lastAction,0);
      return;
    }
    // Resolve only reciprocal adjacent steps. An accepted move alone is insufficient.
    if (miner.calls.some(c=>c.action==='step' && c.direction===6) &&
        haul.calls.some(c=>c.action==='step' && c.direction===2)) {
      assert.equal(miner.calls.length,1);
      assert.equal(haul.calls.length,1);
      [miner.pos,haul.pos] = [haul.pos,miner.pos];
    }
    h.Game.time++; h.reset();
  }
  assert.fail('No harvest after three ticks: '+miner.memory.task+' / '+haul.memory.task);
});

test('six haulers with 16 CARRY on a 13 CARRY route are not renewed at slow miner travel speed', () => {
  const {h, room, source, haul, add} = setup();
  source.pos.findPathTo = goal => Array.from({length:30},()=>({x:goal.x-1,y:goal.y}));
  for (let i=0; i<6; i++) {
    const c = i ? add('extra'+i,'hauler',12+i,30) : haul;
    c.body = Array(i<4 ? 3 : 2).fill(['carry','move']).flat().map(type=>({type,hits:100}));
    c.ticksToLive = i<2 ? 140 : 1200;
  }
  const colony = h.load('colony.snapshot').create(room);
  const plan = h.load('economy.demand').plan(colony,{});
  assert.equal(plan.sources[0].carry,13);
  const request = () => h.load('economy.production').request(colony,plan);
  assert.notEqual(request()?.role,'hauler');
  haul.ticksToLive = h.Game.creeps.extra1.ticksToLive = 30;
  assert.equal(request().role,'hauler');
  assert.equal(request().body.filter(p=>p==='carry').length,3);
});

test('six empty haulers clear the pickup face and cannot take the claimed tile', () => {
  const {h,miner,haul,add,run,at,room} = setup();
  const others = [[11,30],[11,31],[10,31],[9,31],[12,29]].map(([x,y],i)=>add('h'+i,'hauler',x,y));
  run();
  assert.equal(haul.memory.task,'YIELD_MINING_SLOT');
  const targets = new Set();
  for (const c of others) {
    const move = c.calls.find(m=>m.action==='move');
    assert.equal(c.memory.task,'WAIT_MINER_OUTPUT');
    if (c.pos.inRangeTo(haul,1)) assert.ok(move);
    if (!move) continue;
    assert.ok(!move.target.inRangeTo(haul,1));
    assert.equal(move.opts.reusePath,0);
    const blocked = [];
    move.opts.costCallback(room.name,{set(x,y,cost){if(cost===255)blocked.push([x,y]);}});
    assert.ok(blocked.some(([x,y])=>x===10 && y===30));
    targets.add([move.target.x,move.target.y].join(','));
  }
  assert.equal(targets.size,others.filter(c=>c.calls.length).length);
  const block=h.load('territory.policy').blockFor(room.name);
  const movement=h.load('movement.local');
  assert.equal(movement.move(others[0],at(10,30),0,block),-4);
  for (const c of [miner,haul]) {
    movement.move(c,at(28,25),1,block);
    assert.equal(c.calls.length,1,'later movement may not replace either step');
  }
});

test('fatigue defers the swap without losing ownership, including across a reset', () => {
  const {h,miner,haul,run} = setup();
  haul.fatigue=2;
  assert.equal(run().mining.get(miner.name).pos.x,10);
  assert.ok(!haul.calls.some(c=>c.action==='step'));
  h.Game.time++; h.reset(); haul.fatigue=0; run();
  assert.equal(haul.calls[0].direction,2);
  assert.equal(miner.calls[0].direction,6);
});

test('a narrow tunnel needs no spare parking even with a failed first swap', () => {
  const {h,room,miner,haul,run} = setup();
  room.getTerrain=()=>({get:(x,y)=>Number(!(x===10 && y===30 || x>=11 && y===29))});
  miner.move=()=>-4;
  run();
  assert.equal(haul.calls.length,0);
  miner.move=d=>{miner.calls.push({action:'step',direction:d});return 0;};
  h.Game.time++; h.reset(); run();
  assert.equal(haul.calls[0].direction,2);
  assert.equal(miner.calls[0].direction,6);
});

test('unresolved accepted moves retry with a free side step and report confirmed recovery', () => {
  const {h,room,source,miner,haul,at} = setup();
  const record = {};
  function sample() {
    const colony=h.load('colony.snapshot').create(room);
    h.load('economy.metrics').record(colony,record);
    h.load('economy.mining').prepare(colony,record);
    return record.miningSources[source.id];
  }
  const first=sample();
  assert.equal(first.state,'OCCUPIED');
  assert.equal(first.stations[0].occupant,haul.name);
  assert.equal(first.stations[0].action,'SWAP');
  assert.equal(first.harvested,0);
  h.Game.time++; h.reset();
  const retry=sample();
  assert.equal(retry.stations[0].action,'YIELD');
  assert.equal(retry.stations[0].blocked,2);
  assert.notEqual(haul.calls.at(-1).direction,2);
  miner.pos=at(10,30); haul.pos=at(11,30);
  h.Game.time++; h.reset();
  assert.equal(sample().stations[0].action,'ON_TILE');
  h.Game.time++;
  room.getEventLog=()=>[{event:h.constants.EVENT_HARVEST,objectId:miner.id,data:{targetId:source.id,amount:8}}];
  const recovered=sample();
  assert.equal(recovered.stations[0].action,'HARVESTED');
  assert.equal(recovered.stations[0].blocked,0);
  assert.equal(recovered.blockedTicks,2);
  assert.equal(recovered.harvested,8);
  assert.equal(recovered.state,'LOW_WORK');
});

for (const reason of ['held','evacuating','immobile','spawning','defense']) test('no coordinated displacement when '+reason,()=>{
  const {h,miner,haul,objects,room,run}=setup();
  if (reason==='held') h.load('movement.yield').hold(haul);
  if (reason==='evacuating') haul.memory.evacuation={room:room.name};
  if (reason==='immobile') haul.body[1].hits=0;
  if (reason==='spawning') haul.spawning=true;
  if (reason==='defense') objects[h.constants.FIND_HOSTILE_CREEPS]=[{pos:miner.pos}];
  run();
  assert.ok(!haul.calls.some(c=>c.action==='step'));
  assert.ok(!miner.calls.some(c=>c.action==='step'));
  if (reason==='held' || reason==='spawning') assert.equal(haul.calls.length,0);
});

test('incoming miner clears a constrained approach to an empty slot through a queue',()=>{
  const {h,miner,haul,add,at,run,room}=setup();
  room.getTerrain=()=>({get:(x,y)=>Number(!(x===10 && y===30 || x>=11 && y===29))});
  miner.pos=at(13,29); haul.pos=at(11,29);
  const back=add('back','hauler',12,29);
  for(const blocker of [back,haul]){
    const x=miner.pos.x;
    miner.pos.findPathTo=()=>[{x:x-1,y:29},{x:10,y:30}];
    run();
    assert.equal(miner.calls[0].direction,7);
    assert.equal(blocker.calls[0].direction,3);
    [miner.pos,blocker.pos]=[blocker.pos,miner.pos];
    h.Game.time++; h.reset();
  }
  run();
  assert.equal(miner.calls[0].target.getRangeTo(10,30),0);
});

test('a working incumbent survives overlap, then an early or late replacement reclaims the slot',()=>{
  for(const late of [true,false]){
    const {h,miner,haul,add,run,at}=setup();
    [miner.pos,haul.pos]=[haul.pos,miner.pos];
    miner.ticksToLive=late ? 900 : 1;
    let replacement;
    if (!late) replacement=add('incoming','miner',11,30);
    run();
    assert.equal(miner.calls[0].action,'harvest');
    if (replacement) assert.equal(replacement.memory.task,'WAIT_MINING_SLOT');
    delete h.Game.creeps[miner.name];
    haul.pos=at(10,30); h.Game.time++; h.reset();
    if(late) {
      run(); assert.ok(haul.calls.some(c=>c.action==='move' && c.target.getRangeTo(10,30)>0));
      h.Game.time++; replacement=add('incoming','miner',11,30);
    }
    run();
    assert.equal(replacement.calls[0].direction,7);
    assert.equal(haul.calls[0].direction,3);
    [replacement.pos,haul.pos]=[haul.pos,replacement.pos];
    h.Game.time++; h.reset(); run();
    assert.equal(replacement.calls[0].action,'harvest');
  }
});

for(const container of [true,false]) test('collect '+(container?'container energy':'a drop')+' adjacent to the productive station and deliver',()=>{
  const {h,miner,haul,run,objects,spawn}=setup();
  [miner.pos,haul.pos]=[haul.pos,miner.pos];
  const resource={id:'energy',pos:miner.pos,resourceType:'energy',amount:50};
  if(container) objects[h.constants.FIND_STRUCTURES].push({...resource,structureType:'container',store:store(50,2000)});
  else objects[h.constants.FIND_DROPPED_RESOURCES]=[resource];
  run();
  assert.equal(miner.calls[0].action,'harvest');
  assert.equal(haul.calls[0].action,container?'withdraw':'pickup');
  assert.equal(haul.calls[0].target.id,'energy');
  assert.equal(haul.calls.length,1);
  haul.store.energy=50; spawn.store.energy=0;h.Game.time++;h.reset();run();
  assert.equal(haul.calls[0].action,'transfer');
  assert.equal(haul.calls[0].target,spawn);
});

test('regeneration leaves the miner in place and idle carriers off the pickup face',()=>{
  const {miner,haul,source,run}=setup();
  [miner.pos,haul.pos]=[haul.pos,miner.pos];
  source.energy=0; run();
  assert.equal(miner.memory.task,'WAIT_SOURCE_REGEN');
  assert.equal(miner.calls.length,0);
  assert.equal(haul.memory.task,'WAIT_MINER_OUTPUT');
  assert.ok(!haul.calls[0].target.inRangeTo(miner,1));
});

test('two healthy sources with different geometries keep three distinct productive stations',()=>{
  const {h,miner,haul,objects,other,add,run}=setup();
  [miner.pos,haul.pos]=[haul.pos,miner.pos];
  objects[h.constants.FIND_SOURCES].push(other);
  const pair=[add('miner2','miner',34,35),add('miner3','miner',36,35)];
  for(const c of pair)c.memory.sourceId=other.id;
  const colony=run();
  assert.equal(colony.mining.size,3);
  for(const c of [miner,...pair]) {
    assert.equal(c.calls.length,1);
    assert.equal(c.calls[0].action,'harvest');
    assert.equal(c.calls[0].target.id,c.memory.sourceId);
  }
  assert.ok(!h.load('movement.yield').denied(haul,{x:35,y:34}));
});

test('a bootstrap gatherer can reclaim the only slot without a dedicated miner',()=>{
  const {h,miner,haul,room,run}=setup();
  delete h.Game.creeps[miner.name];
  const gatherer=h.addWorker(room,'worker');
  gatherer.pos=miner.pos;
  run();
  assert.equal(gatherer.calls[0].direction,6);
  [gatherer.pos,haul.pos]=[haul.pos,gatherer.pos];
  h.Game.time++; h.reset(); run();
  assert.equal(gatherer.calls[0].action,'harvest');
});

test('an adjacent collector gets a small drop before a distant empty carrier',()=>{
  const {h,miner,haul,add,objects,run}=setup();
  [miner.pos,haul.pos]=[haul.pos,miner.pos];
  const far=add('0far','hauler',20,30);
  far.actionResults.pickup=-9;
  objects[h.constants.FIND_DROPPED_RESOURCES]=[{id:'output',pos:miner.pos,amount:8,resourceType:'energy'}];
  run();
  assert.equal(haul.calls[0].action,'pickup');
  assert.equal(far.memory.task,'WAIT_MINER_OUTPUT');
});

test('a prior coordinated reservation prevents a conflicting mining swap',()=>{
  const {h,haul,miner,add,run}=setup();
  const owner=add('reserved','hauler',11,31);
  h.load('movement.yield').reserve(haul.pos,owner);
  run();
  assert.ok(!miner.calls.some(c=>c.action==='step'));
  assert.ok(!haul.calls.some(c=>c.action==='step'));
});

test('room reports distinguish missing staff, regeneration, empty pickup and inaccessible terrain',()=>{
  const {h,room,source,miner,haul,objects,at}=setup();
  const record={};
  const report=()=>{
    h.Game.time++; h.reset();
    h.load('economy.mining').prepare(h.load('colony.snapshot').create(room),record);
    return record.miningSources[source.id];
  };
  [miner.pos,haul.pos]=[haul.pos,miner.pos];
  source.energy=0;
  assert.equal(report().state,'REGEN');
  source.energy=3000;
  assert.equal(report().pickup,false);
  objects[h.constants.FIND_DROPPED_RESOURCES]=[{id:'output',pos:miner.pos,amount:8,resourceType:'energy'}];
  assert.equal(report().pickup,true);
  delete h.Game.creeps[haul.name];
  assert.equal(report().state,'NO_HAULER');
  delete h.Game.creeps[miner.name];
  assert.equal(report().state,'NO_MINER');
  objects[h.constants.FIND_STRUCTURES].push({id:'wall',structureType:'constructedWall',pos:at(10,30)});
  assert.equal(report().state,'INACCESSIBLE');
});

test('a replacement near expiry approaches the station from the correct side of the source',()=>{
  const {miner,haul,add,run,h}=setup();
  [miner.pos,haul.pos]=[haul.pos,miner.pos];
  const incoming=add('replacement','miner',11,27);
  miner.ticksToLive=60;
  run();
  assert.equal(incoming.calls.length,0,'leave the pickup lane free during overlap');
  miner.ticksToLive=16;
  h.Game.time++; h.reset(); run();
  assert.equal(incoming.memory.task,'WAIT_MINING_SLOT');
  assert.ok(incoming.calls.some(c=>c.action==='move' && c.target.getRangeTo(10,30)===0 && c.opts.range===1));
  assert.equal(miner.calls[0].action,'harvest');
  assert.equal(haul.calls.some(c=>c.action==='step'),false);
});

test('the handoff does not stage a replacement in the only pickup lane',()=>{
  const {miner,haul,room,at,add,run}=setup();
  room.getTerrain=()=>({get:(x,y)=>Number(!(x===10 && y===30 || x===11 && y>=27 && y<=29))});
  miner.pos=at(10,30); miner.ticksToLive=10;
  haul.pos=at(11,29);
  const incoming=add('replacement','miner',11,27);
  run();
  assert.equal(incoming.calls.length,0);
  assert.equal(miner.calls[0].action,'harvest');
});

test('an older demand plan counts the current hauler until its original replacement deadline',()=>{
  const {h,room,source,haul}=setup();
  const colony=h.load('colony.snapshot').create(room);
  const route={id:source.id,work:4,carry:1,travel:12,reachable:true,slots:1};
  const request=()=>h.load('economy.production').request(colony,{sources:[route],workerWork:0});
  haul.ticksToLive=29;
  assert.equal(request(),null);
  haul.ticksToLive=28;
  assert.equal(request().role,'hauler');
  route.haulTravel=0;
  assert.equal(request(),null,'an explicit zero-step approach overrides the older travel estimate');
});

for (const first of ['near','far']) for (const kind of ['drop','container']) {
  test(first+' first: adjacent carrier cannot cover both a large drop and a small '+kind,()=>{
    const {h,miner,haul,add,objects,room,at}=setup();
    [miner.pos,haul.pos]=[haul.pos,miner.pos];
    const far=add('far','hauler',20,30);
    const small={id:'small',pos:miner.pos,amount:8,resourceType:'energy'};
    const large={id:'large',pos:at(11,30),amount:50,resourceType:'energy'};
    objects[h.constants.FIND_DROPPED_RESOURCES]=kind==='drop' ? [small,large] : [large];
    if(kind==='container') objects[h.constants.FIND_STRUCTURES].push({
      id:'small',structureType:'container',pos:miner.pos,store:store(8,2000)});
    far.actionResults.pickup=far.actionResults.withdraw=-9;
    const colony=h.load('colony.snapshot').create(room), jobs=new Map();
    const block=h.load('territory.policy').blockFor(room.name);
    for (const c of first==='near' ? [haul,far] : [far,haul]) h.load('economy.hauler').run(c,colony,block,jobs);
    assert.equal(haul.calls[0]?.target.id,'large');
    assert.equal(far.calls[0]?.target.id,'small');
    assert.equal(jobs.get('pickup:large'),50);
    assert.equal(jobs.get('pickup:small'),8);
    assert.equal(haul.calls.length,1);
  });
}

test('a failed adjacent pickup releases only that claim for the next carrier',()=>{
  const {h,miner,haul,add,objects,room}=setup();
  [miner.pos,haul.pos]=[haul.pos,miner.pos];
  const far=add('far','hauler',20,30);
  objects[h.constants.FIND_DROPPED_RESOURCES]=[{id:'output',pos:miner.pos,amount:18,resourceType:'energy'}];
  haul.actionResults.pickup=-7;
  far.actionResults.pickup=-9;
  const colony=h.load('colony.snapshot').create(room), jobs=new Map([['pickup:output',10]]);
  const block=h.load('territory.policy').blockFor(room.name);
  const run=c=>h.load('economy.hauler').run(c,colony,block,jobs);
  run(haul);
  assert.equal(jobs.get('pickup:output'),10);
  run(far);
  assert.equal(far.calls[0].target.id,'output');
  assert.equal(jobs.get('pickup:output'),18);
});

test('the final step reuses the station claim and still issues both swap intents',()=>{
  const {h,miner,haul,run}=setup();
  const traffic=h.load('movement.yield'), reserve=traffic.reserve;
  const owners=[];
  traffic.reserve=(pos,owner)=>{
    if (pos.getRangeTo(10,30)===0) owners.push(owner.name);
    return reserve(pos,owner);
  };
  run();
  assert.deepEqual(owners,[miner.name]);
  assert.equal(traffic.denied(miner,haul.pos),false);
  assert.equal(traffic.denied(haul,haul.pos),true);
  assert.deepEqual(miner.calls,[{action:'step',direction:6}]);
  assert.deepEqual(haul.calls,[{action:'step',direction:2}]);
});

for (const actor of ['hauler','visitor','power creep']) test('replacement leaves the last approach open beside a '+actor,()=>{
  const {h,room,objects,miner,haul,at,add,run}=setup();
  // Exactly two entrances beside (10,30), with (11,30) occupied for the first tick.
  room.getTerrain=()=>({get:(x,y)=>Number(!(x===10 && y===30 || x===11 && y>=27 && y<=30))});
  miner.pos=at(10,30); miner.ticksToLive=15;
  const incoming=add('incoming','miner',11,27);
  const kind=actor==='power creep' ? h.constants.FIND_POWER_CREEPS : h.constants.FIND_CREEPS;
  if (actor==='hauler') haul.pos=at(11,30);
  else {
    delete h.Game.creeps[haul.name];
    objects[kind]=[{id:'visitor',pos:at(11,30)}];
  }
  run();
  assert.equal(incoming.calls.length,0,'only one unoccupied approach remains');
  assert.equal(miner.calls[0].action,'harvest');
  if (actor==='hauler') haul.pos=at(11,26);
  else objects[kind]=[];
  h.Game.time++; h.reset(); run();
  assert.ok(incoming.calls.some(c=>c.action==='move' && c.target.getRangeTo(10,30)===0 && c.opts.range===1));
  assert.equal(miner.calls[0].action,'harvest');
});

test('congested mining reports the miner and the blocker separately',()=>{
  const {h,miner,haul,run}=setup();
  const cpu=h.load('core.cpu'),m=h.load('core.memory').initialize();
  m.profileTicks=1;cpu.begin(m,1);
  cpu.measure('mining-access:'+miner.room.name,run,true);
  cpu.finish(m);
  const rows=cpu.report().profile.actors;
  for(const c of [miner,haul]){
    assert.ok(rows.some(a=>a.actor===c.name&&a.role===c.memory.role&&a.kind==='intent'&&a.calls===1));
  }
  assert.ok(rows.some(a=>a.actor===miner.name&&a.caller==='mining-access/mining.assign'));
});

test('a hauler yielding the sole mining slot gives up its cargo claim before a teammate dispatches',()=>{
  const {h,room,spawn,haul,miner,add}=setup('miner');
  const peer=add('b','hauler',24,25);
  spawn.store.energy=250;
  haul.store.energy=peer.store.energy=50;
  const mem=h.load('core.memory').initialize();
  h.load('core.assignments').create(mem).track(haul,'DELIVER',spawn.id,50,15,0);
  h.Game.time++;h.reset();
  const m=h.Memory.enclave,snap=h.load('colony.snapshot');
  snap.begin();
  const colony=snap.create(room),reservations=new Map(),work={assignments:h.load('core.assignments').create(m)};
  h.load('economy.mining').prepare(colony,undefined,work.assignments);
  assert.equal(haul.memory.task,'YIELD_MINING_SLOT');
  assert.equal(miner.memory.task,'CLAIM_MINING_SLOT');
  for(const c of colony.workers)h.load('economy.worker').run(c,colony,m.block,reservations,work);
  assert.equal(reservations.get(spawn.id),50);
  assert.equal(peer.calls.find(c=>c.action==='transfer')?.target.id,spawn.id);
  assert.equal(haul.calls.length,1);
  assert.equal(haul.calls[0].action,'step');
  assert.equal(m.assignments.reasons.PREEMPTED,1);
});

test('one station sizes hauling for affordable mining and tracks extension changes',()=>{
  const {h,room,source,miner,haul}=setup();
  room.controller.level=2;
  source.pos.findPathTo=goal=>Array.from({length:24},()=>({x:goal.x-1,y:goal.y}));
  const body=(c,parts)=>{c.body=parts.map(type=>({type,hits:100}));};
  body(miner,['work','work','work','move']);
  body(haul,Array(7).fill(['carry','move']).flat());
  const record={};
  function turn(capacity){
    h.Game.time++;
    room.energyCapacityAvailable=capacity;
    room.energyAvailable=300;
    const snap=h.load('colony.snapshot').create(room);
    const plan=h.load('economy.demand').plan(snap,record);
    return {workerWork:plan.workerWork,source:plan.sources[0],request:h.load('economy.production').request(snap,plan)};
  }
  const first=turn(350);
  assert.notEqual(first.request?.role,'hauler','seven CARRY cover six energy per tick over 52 ticks');
  assert.equal(first.source.carry,7);
  assert.equal(first.workerWork,7,'temporary transport savings must not raise worker demand');
  assert.equal(first.source.work,5,'keep full replacement target');
  assert.equal(turn(450).source.carry,9);
  assert.equal(turn(550).source.carry,11);
  assert.equal(turn(300).source.carry,7,'surviving three-WORK miner still needs service');
  h.reset();
  body(miner,['work','work','move']);
  assert.equal(turn(300).source.carry,5);
  miner.ticksToLive=1;
  const next=turn(350).request;
  assert.equal(next.role,'miner');
  assert.equal(next.body.filter(x=>x==='work').length,3);
  assert.equal(turn(550).request.body.filter(x=>x==='work').length,5);
});

test('two usable stations can cover the source even on 350 capacity',()=>{
  const {h,room,source}=setup();
  room.energyCapacityAvailable=350;
  room.getTerrain=()=>({get:(x,y)=>Number(source.pos.getRangeTo(x,y)<=1 && !(x===10 && y>=29))});
  source.pos.findPathTo=goal=>Array.from({length:24},()=>({x:goal.x-1,y:goal.y}));
  const snap=h.load('colony.snapshot').create(room);
  const [s]=h.load('economy.demand').plan(snap,{}).sources;
  assert.equal(s.slots,2);
  assert.equal(s.carry,11);
});
