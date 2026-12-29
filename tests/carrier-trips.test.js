'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {harness,position,store}=require('./harness');

function setup(remote=false) {
  const h=harness(), home=h.addRoom('W5N1',{level:4}), mine=remote?h.addRoom('W6N1'):home;
  if(remote){
    delete h.Game.spawns[mine.spawn.name];
    mine.room.controller.my=false;
  }
  const source=mine.objects[h.constants.FIND_SOURCES][0];
  const structures=home.objects[h.constants.FIND_STRUCTURES];
  const drops=mine.objects[h.constants.FIND_DROPPED_RESOURCES]=[];
  const at=(x,y=20)=>position(x,y,mine.room.name);
  const pile=(id,x,amount=50)=>({id,amount,pos:at(x),resourceType:'energy'});
  const ext=id=>({id,my:true,structureType:'extension',store:store(),pos:position(12,20)});
  const mem=h.load('core.memory').initialize();
  const op={room:mine.room.name,sourceId:source.id,reason:'ACTIVE'};
  mem.colonies[home.room.name]={expansion:{remotes:[op]}};
  mem.intel[mine.room.name]={sources:[{id:source.id,slots:[{x:19,y:20},{x:21,y:20}]}]};
  h.Game.getObjectById=id=>[...structures,...drops,source,...Object.values(h.Game.creeps)].find(t=>t.id===id)||null;
  function actor(name,energy=0,role=remote?'remoteHauler':'hauler'){
    const c=h.addWorker(mine.room,name,energy);
    Object.assign(c.memory,{role,home:home.room.name,sourceId:source.id,targetRoom:mine.room.name});
    c.pos=at(32);
    Object.assign(c.actionResults,{pickup:-9,transfer:-9,withdraw:-9,harvest:-9});
    return c;
  }
  function tick(...crew){
    h.Game.time++;
    h.reset();
    const m=h.Memory.enclave, tasks=h.load('core.assignments'), work={assignments:tasks.create(m)};
    const colony=h.load('colony.snapshot').create(home.room), map=new Map();
    h.load('movement.local').move=()=>0;
    h.load('movement.remote').approach=()=>0;
    h.load('movement.remote').travel=()=>0;
    if(remote){
      m.intel[home.room.name]={kind:'owned',lastSeen:h.Game.time};
      m.intel[mine.room.name].lastSeen=h.Game.time;
      h.Game.map.describeExits=()=>({3:home.room.name});
      h.Game.map.findRoute=()=>[{room:home.room.name,exit:3}];
      h.context.PathFinder.search=()=>({incomplete:false,path:[position(18,20,home.room.name)]});
    }
    for(const c of crew){
      c.calls=[];
      if(remote) h.load('operations.roles').run(c,m,map,work);
      else h.load('economy.worker').run(c,colony,m.block,map,work);
    }
    work.assignments.finish();
    return {map,...tasks.report(crew[0]?.name)};
  }
  return {h,home,mine,source,structures,drops,at,pile,ext,actor,tick};
}

for(const remote of [false,true]){
  test((remote?'remote':'local')+' pickup retains its share across a reset and reverse dispatch, then releases on death',()=>{
    const {h,actor,drops,pile,tick}=setup(remote);
    const a=actor('a'),b=actor('b');
    drops.push(pile('old',19,70));
    assert.equal(tick(a,b).reserved,70);
    drops.push(pile('near',22));
    const second=tick(b,a);
    assert.equal(a.calls[0].target.id,'old');
    assert.equal(b.calls[0].target.id,'old');
    assert.equal(second.job.amount,20);
    assert.equal(second.reserved,70);
    delete h.Game.creeps.a;
    drops.shift();
    const next=tick(b);
    assert.equal(next.reasons.DEATH,1);
    assert.equal(next.reasons.TARGET_LOST,1);
    assert.equal(next.job.target,'near');
    assert.equal(next.reserved,50);
  });
}

test('an earlier replacement cannot steal the sole in-flight delivery, full and removed targets replan',()=>{
  const {structures,actor,tick,ext}=setup();
  const a=actor('a',50),b=actor('b',50);
  const old=ext('old'), other=ext('new');
  structures.push(old);
  assert.equal(tick(a).job?.target,'old');
  structures.unshift(other);
  const next=tick(b,a);
  assert.equal(next.reserved,100);
  assert.equal(a.calls[0].target,old);
  assert.equal(b.calls[0].target,other);
  other.store.energy=50;
  old.store.energy=35;
  assert.equal(tick(b,a).reserved,15);
  assert.equal(a.calls[0].amount,15);
  assert.equal(b.calls.length,0);
  structures.pop();
  other.store.energy=0;
  assert.equal(tick(a).job.target,'new');
  a.actionResults.transfer=0;
  const done=tick(a,b);
  assert.equal(done.active,0);
  assert.equal(done.map.get('new'),50);
  assert.equal(b.calls.length,0);
});

test('retreat clears remote pickup and resumption chooses the current pile immediately',()=>{
  const {h,home,actor,tick,pile,drops}=setup(true), c=actor('crew');
  drops.push(pile('old',19));
  assert.equal(tick(c).reserved,50);
  const op=()=>h.Memory.enclave.colonies[home.room.name].expansion.remotes[0];
  op().reason='UNSAFE_REMOTE';
  assert.equal(tick(c).reserved,0);
  assert.equal(c.memory.task,'REMOTE_RETREAT');
  assert.equal(c.calls.length,0);
  drops.splice(0,1,pile('fresh',21));
  op().reason='ACTIVE';
  assert.equal(tick(c).job.target,'fresh');
});

test('two incoming remote miners retain different stations, with no claim on the incumbent tile',()=>{
  const {actor,tick,at,source}=setup(true);
  const a=actor('first',0,'remoteMiner'),b=actor('second',0,'remoteMiner');
  const state=tick(a,b);
  assert.equal(state.active,2);
  assert.equal(state.reserved,0);
  assert.equal(a.memory.miningSpot.x,19);
  assert.equal(b.memory.miningSpot.x,21);
  tick(b,a);
  assert.equal(a.memory.miningSpot.x,19);
  a.pos=at(19);
  a.actionResults.harvest=0;
  const c=actor('third',0,'remoteMiner');
  tick(c,b,a);
  assert.equal(c.memory.task,'REMOTE_WAIT_MINING_SPACE');
  assert.equal(a.calls[0].target,source);
  assert.equal(b.memory.miningSpot.x,21);
});

test('source changes and a same-name replacement cannot inherit a cargo claim',()=>{
  const {h,mine,actor,tick,pile,drops}=setup();
  const c=actor('hauler');
  drops.push(pile('drop',19));
  tick(c);
  c.memory.sourceId=mine.objects[h.constants.FIND_SOURCES][1].id;
  assert.equal(tick(c).reasons.PREEMPTED,1);
  assert.equal(c.memory.task,'WAIT_MINER_OUTPUT');
  c.memory.sourceId=mine.objects[h.constants.FIND_SOURCES][0].id;
  tick(c);
  const replacement=actor(c.name);
  replacement.id='new-owner';
  const next=tick(replacement);
  assert.equal(next.reasons.DEATH,1);
  assert.equal(next.job.owner,'new-owner');
  assert.equal(next.reserved,50);
});

test('a stalled distributor yields one turn and resumes without holding a phantom delivery',()=>{
  const {h,actor,structures,ext,tick}=setup();
  const c=actor('distributor',50,'distributor');
  structures.push(ext('extension'));
  const {job}=tick(c);
  h.Game.time=job.expires-1;
  const released=tick(c);
  assert.equal(released.reasons.TIMEOUT,1);
  assert.equal(released.reserved,0);
  assert.equal(c.calls.length,0);
  assert.equal(tick(c).job.target,'extension');
});

test('a local miner reaches its saved station across reset without reserving any energy',()=>{
  const {actor,source,at,tick}=setup();
  const miner=actor('miner',0,'miner');
  const first=tick(miner), {x,y}=miner.memory.miningSpot;
  assert.equal(first.job.target,source.id);
  assert.equal(first.reserved,0);
  assert.equal(tick(miner).acquired,1);
  miner.pos=at(x,y);
  const next=tick(miner);
  assert.equal(next.active,0);
  assert.equal(next.reasons.COMPLETE,1);
  assert.equal(miner.calls[0].action,'harvest');
  assert.equal(miner.calls[0].target,source);
});

test('remote and local haulers cannot promise the same remaining free storage',()=>{
  const {h,home,actor}=setup(true);
  const bank=home.room.storage={id:'bank',my:true,structureType:'storage',store:store(925,1000),pos:position(8,20)};
  home.objects[h.constants.FIND_STRUCTURES].push(bank);
  const a=actor('local',50,'hauler'), b=actor('remote',50);
  a.memory.sourceId=home.objects[h.constants.FIND_SOURCES][0].id;
  for(const c of [a,b]) {c.room=home.room;c.pos=position(20,20);}
  for(const crew of [[a,b],[b,a]]){
    h.reset();h.Game.time++;
    const m=h.Memory.enclave, tasks=h.load('core.assignments'), work={assignments:tasks.create(m)};
    const deliveries=new Map();
    for(const c of crew){
      c.calls=[];
      if(c===b)h.load('operations.roles').run(c,m,deliveries,work);
      else h.load('economy.worker').run(c,h.load('colony.snapshot').create(home.room),m.block,deliveries,work);
    }
    work.assignments.finish();
    assert.equal(tasks.report().reserved,75);
    assert.equal(deliveries.get(bank.id),75);
    assert.deepEqual([a.calls[0].amount,b.calls[0].amount],[50,25]);
  }
});

test('a retreat with a partial load finishes delivery even if the operation reopens en route',()=>{
  const {h,home,actor,tick,pile,drops}=setup(true);
  const c=actor('partial');
  drops.push(pile('old',20));
  c.store.energy=15;
  const op=()=>h.Memory.enclave.colonies[home.room.name].expansion.remotes[0];
  tick(c);
  op().reason='UNSAFE_REMOTE';
  assert.equal(tick(c).active,0);
  op().reason='ACTIVE';
  tick(c);
  assert.equal(c.memory.task,'REMOTE_RETURN');
  assert.equal(c.calls.length,0);
  c.room=home.room;
  c.pos=position(15,12);
  home.spawn.store.energy=250;
  assert.equal(tick(c).job.target,home.spawn.id);
  assert.equal(c.calls[0].amount,15);
});

for(const ownerFirst of [true,false]) test('adjacent pickup honors retained cargo after reset, owner first='+ownerFirst,()=>{
  const {actor,at,pile,drops,tick}=setup();
  const owner=actor('z-owner');
  drops.push(pile('reserved',19));
  assert.equal(tick(owner).job.target,'reserved');
  owner.pos=at(23);
  drops.push(pile('adjacent',22));
  const other=actor('a-adjacent');
  other.pos=at(18);
  const state=ownerFirst ? tick(owner,other) : tick(other,owner);
  assert.equal(owner.calls[0].target.id,'reserved');
  assert.equal(other.calls[0].target.id,'adjacent');
  assert.equal(state.reserved,100);
  assert.equal(state.map.get('pickup:reserved'),50);
  assert.equal(state.map.get('pickup:adjacent'),50);
  assert.equal(state.reasons.PRIORITY,undefined);
});

for (const remote of [false,true]) {
  test((remote?'remote':'local')+' dispatch counts new and renewed cargo exactly once',()=>{
    const {h,actor,drops,pile,tick}=setup(remote);
    const crew=['a','b','c'].map(name=>actor(name));
    const stock=pile('supply',19,70);
    drops.push(stock);
    const issued=remote?'supply':'pickup:supply';
    const check=(expected)=>{
      const state=tick(...crew);
      const ledger=h.load('core.assignments');
      assert.deepEqual(crew.map(c=>ledger.report(c.name).job?.amount||0),expected);
      assert.equal(state.map.get(issued),stock.amount);
      assert.equal(state.reserved,stock.amount);
      assert.equal(ledger.create(h.Memory.enclave).outstanding('next','COLLECT',stock.id),stock.amount);
    };
    // Two travelers share 70. A third must not claim it again.
    check([50,20,0]);
    // Rehydrate, renew both travelers and dispatch only the remaining 10.
    stock.amount=110;
    check([50,50,10]);
  });
}
