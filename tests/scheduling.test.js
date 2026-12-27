'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,position}=require('./harness');
const {world}=require('./defense-fixture');

function configured(intervals){
  const config=require('../core.config');
  const settings={...config,intervals:{...config.intervals,...intervals}};
  return harness({},{sources:{'core.config':'module.exports='+JSON.stringify(settings)}});
}

test('only the configured operation changes cadence, across serialization and global resets',()=>{
  function turns(period){
    const h=configured({regional:period,market:6}),calls={regional:[],market:[]};
    h.addRoom();
    h.load('core.memory').initialize();
    for(let tick=1;tick<=60;tick++){
      h.Game.time=tick;
      if(tick===27)h.reset();
      const m=h.Memory.enclave,cpu=h.load('core.cpu');
      cpu.begin(m,1);
      const schedule=cpu.scheduler(m);
      for(const name of Object.keys(calls))schedule.periodic(name,undefined,()=>calls[name].push(tick));
      cpu.finish(m);h.persistMemory();
    }
    return calls;
  }
  const slow=turns(12),fast=turns(6);
  assert.equal(slow.regional.length,5);assert.equal(fast.regional.length,10);
  assert.deepEqual(slow.market,[6,12,18,24,30,36,42,48,54,60]);
  assert.deepEqual(slow.market,fast.market);
});

test('overlapping regional work separates, retries and preserves force across reset',()=>{
  const h=configured({market:8,regional:8,ranking:8}),calls=[];
  h.addRoom();h.load('core.memory').initialize();
  for(let tick=7;tick<=13;tick++){
    h.Game.time=tick;h.Game.cpu.bucket=tick<=9?10:5000;
    if(tick===9)h.reset();
    const cpu=h.load('core.cpu'),m=h.Memory.enclave;
    cpu.begin(m,1);
    const schedule=cpu.scheduler(m);
    for(const key of ['regional','market','ranking'])
      schedule.periodic(key,undefined,()=>calls.push([key,tick]),tick===8?'MISSION_CHANGE':undefined);
    cpu.finish(m);
    if(tick===8)assert.equal(m.cpu.deferred.regional.reason,'LOW_BUCKET');
    h.persistMemory();
  }
  assert.deepEqual(calls,[['regional',10],['market',11],['ranking',12]]);
  const row=h.load('core.cpu').report().schedule.ranking;
  assert.equal(row.forced,1);assert.equal(row.reason,'MISSION_CHANGE');
  assert.equal(row.last,12);assert.equal(row.next,20);assert.equal(row.deferred,3);
});

test('staggering is independent of traversal order and avoids synchronized surveys',()=>{
  const h=harness(),rooms=Array.from({length:9},(_,i)=>'W'+(i+1)+'N1');
  for(const name of ['planning','assessment','workforce','investment','relief','remoteSurvey']){
    const offsets=rooms.map(n=>h.load('core.cpu').phase(name,n));
    assert.equal(new Set(offsets).size,9);
    h.reset();
    assert.deepEqual(rooms.slice().reverse().map(n=>h.load('core.cpu').phase(name,n)),offsets.reverse());
  }
});

test('growth scope coalesces ownership, spawn, RCL and mission changes without tracking energy noise',()=>{
  const h=harness(),a=h.addRoom(),b=h.addRoom('W6N1');
  const m=h.load('core.memory').initialize(),cpu=h.load('core.cpu');
  cpu.begin(m,1);
  const check=(...rooms)=>cpu.changes(m,rooms.map(r=>h.load('colony.snapshot').create(r.room)));
  assert.equal(check(a),undefined);
  a.room.energyAvailable--;assert.equal(check(a),undefined);
  assert.equal(check(a,b),'COLONY_CHANGE');
  h.Game.time=2;delete h.Game.spawns[a.spawn.name];assert.equal(check(a,b),undefined);
  h.Game.time=11;assert.equal(check(a,b),'COLONY_CHANGE');
  h.Game.time=21;a.controller.level++;assert.equal(check(a,b),'COLONY_CHANGE');
  h.Game.time=31;assert.equal(check(a),'COLONY_CHANGE');
  h.Game.time=41;m.claimMission={id:'job'};assert.equal(check(a),'MISSION_CHANGE');
  h.Game.time=51;delete m.claimMission;assert.equal(check(a),'MISSION_CHANGE');
});

test('static budget projections leave cash, damage and changed mine prices live',()=>{
  const {h,home}=world(),m=h.Memory.enclave,name=home.room.name,rec=m.colonies[name];
  const cpu=h.load('core.cpu'),budget=h.load('economy.budget');
  const wall={structureType:'constructedWall',pos:position(20,18,name),hits:500,hitsMax:1e7};
  home.objects[h.constants.FIND_STRUCTURES].push(wall);
  rec.perimeter={version:2,tiles:[{type:'constructedWall',x:20,y:18}]};
  const update=()=>{
    cpu.begin(m,1);
    budget.update(h.load('colony.snapshot').create(home.room),rec);
    cpu.finish(m);
  };
  h.Game.time=cpu.next('assessment',name,10);update();
  const old=rec.budget,op=rec.expansion.remotes[0],net=op.netIncome;
  h.Game.time++;wall.hits+=100;home.room.storage.store.energy=1;
  op.carry+=8;update();
  assert.ok(op.netIncome<net);
  assert.equal(rec.budget.stored,1);assert.equal(rec.budget.reason,'RESERVE_RECOVERY');
  assert.equal(old.fortificationEnergy-rec.budget.fortificationEnergy,1);
  assert.equal(cpu.report().schedule['assessment:'+name].executions,1);
  rec.perimeter.tiles[0].x++;h.Game.time++;update();
  assert.equal(rec.budget.constructionEnergy,1);
  assert.equal(cpu.report().schedule['assessment:'+name].reason,'PERIMETER_OR_SITE');
  assert.equal(cpu.report().schedule['profitability:'+name].reason,'ROUTE_OR_DELIVERY');
});

test('cached workforce targets do not hide a lost miner or a destroyed spawn',()=>{
  const h=harness(),{room,spawn}=h.addRoom('W5N1',{level:4});
  room.energyAvailable=room.energyCapacityAvailable=800;
  const cpu=h.load('core.cpu'),m=h.load('core.memory').initialize(),record=m.colonies[room.name]={};
  const miner=h.addWorker(room,'miner');
  miner.memory.role='miner';miner.memory.sourceId=room.find(h.constants.FIND_SOURCES)[0].id;
  miner.body=Array(5).fill({type:'work',hits:100});
  function plan(){
    cpu.begin(m,1);
    const colony=h.load('colony.snapshot').create(room);
    const demand=h.load('economy.demand').plan(colony,record);
    return {demand,request:h.load('economy.production').request(colony,demand)};
  }
  h.Game.time=cpu.next('workforce',room.name,10);
  assert.equal(plan().request.role,'hauler');
  h.Game.time++;delete h.Game.creeps.miner;
  assert.equal(plan().request.role,'miner');
  assert.equal(cpu.report().schedule['workforce:'+room.name].executions,1);
  h.Game.time++;delete h.Game.spawns[spawn.name];
  assert.ok(plan().demand.sources.every(s=>!s.reachable));
  assert.equal(cpu.report().schedule['workforce:'+room.name].forced,2);
});

test('market receipts settle once even if the evaluation is refused for lack of CPU',()=>{
  const h=harness(),{room}=h.addRoom(),name=room.name;
  const m=h.load('core.memory').initialize(),rec=m.colonies[name]={};
  h.context.ORDER_SELL='sell';
  h.Game.market={incomingTransactions:[{time:99,to:name,from:'W6N1',amount:500,resourceType:'energy',
    order:{id:'bid',price:5,type:'sell'}}],getHistory:()=>assert.fail('no evaluation'),calcTransactionCost:()=>20};
  m.market={pending:{buy:true,id:'bid',room:name,tick:99}};
  h.Game.cpu.bucket=0;
  for(const t of [100,101]){
    h.Game.time=t;
    const cpu=h.load('core.cpu');cpu.begin(m,1);
    h.load('industry.market').run([],m,new Map(),cpu.scheduler(m));
    assert.equal(m.cpu.deferred.market.since,100);
  }
  assert.equal(m.market.reason,'BOUGHT_ENERGY');
  assert.equal(m.market.pending,undefined);
  assert.equal(rec.tradeFlows.energyIn,500);assert.equal(rec.tradeFlows.creditsSpent,2500);
  assert.equal(rec.tradeFlows.marketFees,20);
});

test('profiling separates shared economic guards and reports inclusive scheduling costs without double counting',()=>{
  const h=harness(),{room}=h.addRoom(),m=h.load('core.memory').initialize();
  const cpu=h.load('core.cpu'),runtime=h.load('core.runtime');
  let used=0;h.Game.cpu.getUsed=()=>used;
  m.profileTicks=2;
  const shared=['regional-supply','claim-ranking','claim-funding','campaign','keeper-outpost',
    'industry-terminals','industry-market','economy-observation','economic-passage'];
  for(let t=1;t<=3;t++){
    h.Game.time=t;cpu.begin(m,1);
    for(const k of shared)runtime.guard(m,k,()=>{used+=2;});
    for(const k of ['budget','growth','operations','industry'])runtime.guard(m,k+':'+room.name,()=>{used++;});
    if(t===1)cpu.track('market',()=>runtime.guard(m,'industry-market',()=>{used+=4;}));
    cpu.finish(m);used=0;
  }
  const report=cpu.report(),p=report.profile;
  assert.equal(p.ticks,2);assert.equal(m.profileTicks,0);
  for(const key of shared)assert.equal(p.shared[key],key==='industry-market'?8:4);
  assert.deepEqual({...p.rooms[room.name]},{budget:2,growth:2,operations:2,industry:2});
  assert.equal(p.total,48);assert.equal(p.unattributed,0);
  assert.equal(report.schedule.market.perExecution,4);assert.equal(report.schedule.market.perTick,2);
});

test('source travel refreshes spread after startup without forcing unchanged workforce decisions',()=>{
  const h=harness();
  const rooms=['W1N1','W2N1','W3N1','W4N1','W5N1','W6N1','W7N1','W8N1','W9N1'];
  const colonies=rooms.map(name=>{
    const {room}=h.addRoom(name,{level:4});
    room.energyCapacityAvailable=800;
    return h.load('colony.snapshot').create(room);
  });
  const m=h.load('core.memory').initialize(),cpu=h.load('core.cpu'),demand=h.load('economy.demand');
  const turns=new Set();
  for(let t=1;t<=125;t++){
    h.Game.time=t;cpu.begin(m,rooms.length);
    for(const c of colonies){
      const rec=m.colonies[c.room.name]||={};
      demand.plan(c,rec);
      const tick=rec.routes[c.sources[0].id].tick;
      if(t>1 && tick===t){assert.ok(t>=101);turns.add(t);}
    }
    cpu.finish(m);
  }
  assert.equal(turns.size,rooms.length);
  for(const n of rooms){
    const row=cpu.report().schedule['workforce:'+n];
    assert.equal(row.forced,1);assert.equal(row.reason,'COLD');
    assert.equal(cpu.report().schedule['demandRoute:'+n].executions,4);
  }
});

test('over-budget early safety gates cannot starve overdue late work',()=>{
  const h=configured({market:1}),calls=[];
  h.addRoom();h.load('core.memory').initialize();
  h.Game.cpu.getUsed=()=>75;
  for(let tick=1;tick<=28;tick++){
    h.Game.time=tick;
    const cpu=h.load('core.cpu'),m=h.Memory.enclave;
    cpu.begin(m,1);
    const schedule=cpu.scheduler(m);
    schedule.periodic('market',undefined,()=>assert.fail('must preserve 70% ceiling'));
    schedule('visual:W5N1',()=>assert.fail('visuals cannot borrow'));
    schedule('planning:W5N1',()=>calls.push(tick));
    cpu.finish(m);
  }
  assert.deepEqual(calls,[26]);
  assert.equal(h.Memory.enclave.cpu.deferred.market.since,1);
});

test('home index follows reassignment and includes same-tick births before reconciliation',()=>{
  const h=harness(),{room}=h.addRoom(),other=h.addRoom('W6N1').room;
  const actor=h.addWorker(room,'support');
  const snapshot=h.load('colony.snapshot'),actors=snapshot.begin();
  actor.memory.home=other.name;
  snapshot.indexHomes(actors);
  assert.equal(snapshot.assigned(room.name).length,0);
  assert.equal(snapshot.assigned(other.name)[0],actor);
  const birth=h.addWorker(other,'new');
  birth.memory.role='industryHauler';birth.spawning=true;
  snapshot.indexHomes(Object.values(h.Game.creeps));
  assert.equal(h.load('industry.stock').crew(other)[0],birth);
  h.Game.time++;delete h.Game.creeps.new;
  assert.equal(h.load('industry.stock').crew(other).length,0);
});
