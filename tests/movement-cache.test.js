'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,position}=require('./harness');

function setup(){
  const h=harness(),home=h.addRoom('E41S11',{level:4}).room,target='E42S11';
  const m=h.load('core.memory').initialize();
  h.Game.map.describeExits=n=>n===home.name?{3:target}:{7:home.name};
  let routes=0,tiles=0;
  h.Game.map.findRoute=()=>{routes++;return [{room:target,exit:3}];};
  h.context.PathFinder.search=from=>{
    tiles++;
    const path=[];
    for(let x=from.x+1;x<50;x++)path.push(position(x,from.y,home.name));
    for(let x=0;x<=2;x++)path.push(position(x,from.y,target));
    return {incomplete:false,path,cost:path.length};
  };
  const c=h.addWorker(home,'probe');c.memory.role='scout';c.pos=position(24,24,home.name);
  const run=()=>h.load('movement.remote').travel(c,target,m,true);
  return {h,home,target,m,c,run,routes:()=>routes,tiles:()=>tiles};
}

test('a 257th route evicts one entry and preserves the other 255',()=>{
  const {h,home,target,m,routes}=setup();
  // Mix nine real directional exclusions into 257 distinct route policies.
  const get=i=>{
    const blocked={};
    for(let bit=0;bit<9;bit++)if(i&(1<<bit))blocked['E'+(41+bit)+'S15/E'+(41+bit)+'S16']=h.Game.time+20;
    return h.load('territory.routes').find(home.name,target,m,home.name,'test','scout',blocked);
  };
  for(let i=0;i<=256;i++)assert.equal(get(i)[0].room,target);
  assert.equal(routes(),257);
  for(let i=1;i<=256;i++)get(i);
  assert.equal(routes(),257);
  get(0);assert.equal(routes(),258);
});

test('remote movement follows the saved path but replans after a displacement',()=>{
  const {h,home,c,run,tiles}=setup();
  assert.equal(run(),0);
  c.pos=position(25,24,home.name);h.Game.time++;
  assert.equal(run(),0);assert.equal(tiles(),1);
  c.pos=position(25,30,home.name);h.Game.time++;
  assert.equal(run(),0);assert.equal(tiles(),2);
  assert.equal(c.calls.at(-1).path[0].y,30);
});

test('reusing a name cannot give a replacement creep the previous tile path',()=>{
  const {h,c,run,tiles}=setup();
  assert.equal(run(),0);c.id='new-owner';h.Game.time++;
  assert.equal(run(),0);assert.equal(tiles(),2);
});

test('a displaced engineer next to the original step must get fresh directions',()=>{
  const {h,c,home,m}=setup();
  home.controller.pos=position(30,30,home.name);
  c.memory.role='engineer';
  const run=()=>h.load('movement.local').move(c,position(14,10,home.name),2,m.block);
  let searches=0;
  function start(y){
    c.pos=position(10,y,home.name);
    c.pos.findPathTo=()=>{searches++;return [{x:11,y:10,direction:y===10?3:2},{x:12,y:10,direction:3}];};
  }
  start(10);assert.equal(run(),0);start(11);h.Game.time++;
  assert.equal(run(),0);assert.equal(searches,2);
  assert.equal(c.calls.at(-1).path[0].direction,2);
});

test('a cached approach rechecks current route restrictions before another move',()=>{
  const {h,m,c,run,tiles,target}=setup();
  assert.equal(run(),0);
  h.Game.time++;
  m.intel[target]={lastSeen:h.Game.time,unsafeUntil:h.Game.time+10};
  assert.equal(run(),h.constants.ERR_NO_PATH);
  delete m.intel[target];
  h.Game.map.getRoomStatus=n=>({status:n===target?'closed':'normal'});
  assert.equal(run(),h.constants.ERR_NO_PATH);
  assert.equal(c.calls.length,1);
  assert.equal(tiles(),1);
});

test('changing role, losing globals and expiring a path all require a fresh search',()=>{
  const {h,c,run,tiles}=setup();
  assert.equal(run(),0);
  c.memory.role='remoteMiner';h.Game.time++;
  assert.equal(run(),0);assert.equal(tiles(),2);
  h.Game.time+=h.load('core.config').intervals.tilePath;
  assert.equal(run(),0);assert.equal(tiles(),2);
  h.Game.time++;assert.equal(run(),0);assert.equal(tiles(),3);
  const search=h.context.PathFinder.search;
  h.reset();h.context.PathFinder.search=search;
  assert.equal(h.load('movement.remote').travel(c,'E42S11',h.Memory.enclave,true),0);
  assert.equal(tiles(),4);
});

test('closing a public rampart invalidates the next step before issuing a move',()=>{
  const {h,c,home,run,tiles}=setup();
  const rampart={structureType:'rampart',isPublic:true,my:false,pos:position(25,24,home.name)};
  home.find(h.constants.FIND_STRUCTURES).push(rampart);
  assert.equal(run(),0);
  h.Game.time++;
  assert.equal(run(),0);assert.equal(tiles(),1);
  h.Game.time++;
  rampart.isPublic=false;
  h.context.PathFinder.search=()=>({incomplete:true,path:[]});
  assert.equal(run(),h.constants.ERR_NO_PATH);
  assert.equal(c.calls.length,2);
});

function choke(local=false){
  const {h,c,home,target,m}=setup();
  c.memory.role=local?'engineer':'scout';
  const miner=h.addWorker(home,'miner');
  miner.memory.role='miner';miner.pos=position(25,24,home.name);
  const goal=position(27,24,home.name),limits=[];
  let detour=false;
  const path=blocked=>{
    if(blocked&&!detour)return [];
    return [position(25,blocked?23:24,home.name),position(26,24,home.name)];
  };
  c.pos.findPathTo=(to,opts)=>{
    limits.push(opts.maxOps);
    return path(!opts.ignoreCreeps&&miner.pos.y===24);
  };
  const search=(from,goal,opts)=>{
    limits.push(opts.maxOps);
    const steps=path(opts.roomCallback(home.name).get(25,24)===255);
    if(steps.length)for(let x=27;x<=51;x++)steps.push(position(x%50,24,x<50?home.name:target));
    // The occupancy search runs out of budget. Static geometry still
    // reaches the goal, but the live miner prevents the first move.
    return {incomplete:!steps.length,path:steps,cost:steps.length,
      ops:steps.length?steps.length*2:opts.maxOps};
  };
  const run=()=>{
    h.context.PathFinder.search=search;
    const memory=h.Memory.enclave;
    return local?h.load('movement.local').move(c,goal,1,memory.block):
      h.load('movement.remote').travel(c,target,memory,true);
  };
  return {h,c,home,miner,limits,run,open:()=>{detour=true;}};
}

for(const local of [false,true]){
  const kind=local?'work':'travel';
  test(kind+' bounds repeated traffic searches, checks each step and resumes immediately after a reset',()=>{
    const {h,c,miner,limits,run}=choke(local);
    for(let i=0;i<20;i++){
      if(i===9)h.reset();else h.persistMemory();
      h.Game.time++;
      assert.equal(run(),h.constants.ERR_BUSY);
      assert.equal(c.memory.moveReason,'WAIT_TRAFFIC');
      assert.equal(c.calls.length,0);
    }
    assert.ok(limits.length<=(local?24:12),limits.length+' searches');
    assert.ok(limits.reduce((a,b)=>a+b,0)<=144000);
    assert.equal(c.memory.travelBlocked,undefined);
    assert.equal(c.memory.scoutBlockedExits,undefined);
    miner.pos=position(25,22,c.room.name);
    h.Game.time++;
    assert.equal(run(),h.constants.OK);
    assert.equal(c.calls.at(-1).path[0].y,24);
  });

  test(kind+' periodically tries an open detour during a persistent traffic jam',()=>{
    const {h,c,run,open}=choke(local);
    assert.equal(run(),h.constants.ERR_BUSY);
    open();
    for(let i=0;i<h.load('core.config').intervals.tilePath&&!c.calls.length;i++){
      h.Game.time++;run();
    }
    assert.equal(c.calls.at(-1)?.path[0].y,23);
  });
}

test('an urgent scout withdrawal can immediately search past a civilian traffic wait',()=>{
  const {h,c,run,open}=choke();
  assert.equal(run(),h.constants.ERR_BUSY);
  open();h.Game.time++;c.memory.task='SCOUT_RETREAT';
  assert.equal(run(),h.constants.OK);
  assert.equal(c.calls.at(-1).path[0].y,23);
});

test('a spent static search budget cannot establish a physical exit failure',()=>{
  const {h,c,run}=setup();
  let calls=0;
  h.context.PathFinder.search=(from,goal,opts)=>{
    calls++;
    return {incomplete:true,path:[],ops:opts.maxOps};
  };
  for(let i=0;i<3;i++){
    assert.equal(run(),h.constants.ERR_BUSY);
    assert.equal(c.memory.moveReason,'SEARCH_LIMIT');
    h.Game.time++;
  }
  assert.equal(calls,2);
  c.memory.task='SCOUT_RETREAT';
  assert.equal(run(),h.constants.ERR_BUSY);
  assert.equal(calls,4);
});

test('sealed work paths skip redundant detours but recheck physical access every tick',()=>{
  const {h,c,home,m}=setup();
  c.memory.role='engineer';
  const target=position(27,24,home.name);
  let sealed=true,calls=0;
  c.pos.findPathTo=()=>{
    calls++;
    return sealed?[]:[{x:25,y:24,direction:3},{x:26,y:24,direction:3}];
  };
  const run=()=>h.load('movement.local').move(c,target,1,m.block);
  for(let i=0;i<3;i++){
    assert.equal(run(),h.constants.ERR_NO_PATH);h.Game.time++;
  }
  assert.equal(calls,6);
  assert.equal(c.calls.length,0);
  sealed=false;
  assert.equal(run(),h.constants.OK);
  assert.equal(c.calls.length,1);
});

for(const local of [true,false])test('a newly closed door overrides a pending '+(local?'work':'travel')+' detour',()=>{
  const {h,c,miner,home,run,open,limits}=choke(local);
  assert.equal(run(),h.constants.ERR_BUSY);
  home.find(h.constants.FIND_STRUCTURES).push({structureType:'rampart',isPublic:false,my:false,pos:miner.pos});
  open();h.Game.time++;
  const before=limits.length;
  assert.equal(run(),h.constants.OK);
  assert.ok(limits.length>before);
  assert.equal(c.calls.at(-1).path[0].y,23);
});

for(const clear of [true,false])test('survey progress distinguishes congestion from a wall across reset, clearing='+clear,()=>{
  const {h,c,miner,run}=choke();
  const target='E42S11',edge=c.room.name+'/'+target;
  h.Game.time=100;
  assert.ok(h.load('operations.survey').claim(c,h.Memory.enclave,target,'routine'));
  for(let i=0;i<=65;i++){
    if(i===17)h.reset();else h.persistMemory();
    h.Game.time++;
    const m=h.Memory.enclave;
    h.load('operations.survey').progress(c,m);
    if(i===65){
      assert.equal(c.memory.targetRoom,undefined);
      assert.ok(c.memory.scoutBlockedExits[edge]-h.Game.time<=12);
      assert.equal(m.survey.edges[edge],undefined);
      return;
    }
    assert.equal(c.memory.targetRoom,target,'lost survey at tick '+i);
    if(clear&&i===40){
      miner.pos=position(25,22,c.room.name);
      assert.equal(run(),h.constants.OK);
      assert.equal(c.calls.length,1);
      return;
    }
    assert.equal(run(),h.constants.ERR_BUSY);
  }
});

test('a disconnected exit below the static search limit still reports no route',()=>{
  const {h,c,run}=setup();
  const limits=[];
  h.context.PathFinder.search=(from,goal,opts)=>{
    limits.push(opts.maxOps);
    return {incomplete:true,path:[],ops:opts.maxOps-1,cost:0};
  };
  assert.equal(run(),h.constants.ERR_NO_PATH);
  assert.equal(c.memory.moveReason,'NO_COMPLETE_ROUTE');
  const {detour,travel}=h.load('core.config').movementOps;
  assert.deepEqual(limits,[detour,travel]);
  assert.equal(c.calls.length,0);
});
