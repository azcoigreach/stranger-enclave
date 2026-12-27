'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {position}=require('./harness');
const {world,enemy,defender}=require('./defense-fixture');

function claim(){
  const w=world(),{h,home,remote}=w;
  remote.controller.my=true;
  remote.controller.owner=home.controller.owner;
  const site={structureType:'spawn',pos:position(20,20,remote.room.name)};
  remote.objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[site];
  h.Memory.enclave.claimMission={home:home.room.name,target:remote.room.name,phase:'support'};
  const snapshot=r=>h.load('colony.snapshot').create(r.room);
  const update=()=>{
    w.observe();
    h.load('defense.dispatch').update([snapshot(home),snapshot(remote)],h.Memory.enclave);
    return h.load('defense.dispatch').request(snapshot(home),h.Memory.enclave);
  };
  return {...w,site,update};
}

test('a first-spawn guard is posted before contact, holds through scouts and resets, and hands off at tower completion',()=>{
  const w=claim(),{h,home,remote,site}=w;
  const req=w.update();
  assert.equal(req?.role,'spawnGuard');
  assert.ok(req.body.includes('ranged_attack'));
  assert.ok(req.body.lastIndexOf('move')<req.body.indexOf('ranged_attack'));
  home.spawn.spawning={name:'pending'};
  h.Memory.creeps={pending:{role:req.role,targetRoom:req.targetRoom}};
  h.Game.time++;w.reset();assert.equal(w.update(),null);
  home.spawn.spawning=null;
  const c=defender(w,req.body,'guard',remote);
  Object.assign(c.memory,{role:req.role,targetRoom:req.targetRoom});
  c.pos=position(site.pos.x-1,site.pos.y,remote.room.name);
  const run=()=>h.load('defense.guard').run(c,h.Memory.enclave);
  const scout=enemy(w,remote,['move'],{owner:{username:'visitor'},pos:position(22,20,remote.room.name)});
  assert.equal(w.update(),null);run();
  assert.ok(c.calls.some(a=>a.action==='rangedAttack'&&a.target===scout));
  assert.ok(c.calls.some(a=>a.action==='path'));
  c.calls=[];remote.objects[h.constants.FIND_HOSTILE_CREEPS]=[];
  h.Game.time+=30;w.reset();assert.equal(w.update(),null);run();
  assert.equal(c.memory.role,'spawnGuard');assert.equal(c.calls.length,0);
  c.ticksToLive=10;assert.equal(w.update()?.role,'spawnGuard');
  h.Game.spawns[remote.spawn.name]=remote.spawn;
  delete h.Memory.enclave.claimMission;
  const towerSite={structureType:'tower',pos:position(28,28,remote.room.name)};
  remote.objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[towerSite];
  remote.objects[h.constants.FIND_STRUCTURES]=[remote.spawn];
  home.spawn.spawning=null;
  remote.spawn.spawning={name:'building-worker'};
  h.Game.time++;w.reset();
  assert.equal(w.update()?.targetRoom,remote.room.name);
  c.pos=position(27,28,remote.room.name);
  c.calls=[];run();assert.equal(c.memory.role,'spawnGuard');assert.equal(c.calls.length,0);
  assert.equal(c.memory.task,'GUARD_FIRST_TOWER');
  const intruder=enemy(w,remote,['move'],{pos:position(29,28,remote.room.name)});
  run();assert.ok(c.calls.some(a=>a.action==='rangedAttack'&&a.target===intruder));
  remote.objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[];
  remote.objects[h.constants.FIND_STRUCTURES].push({...towerSite,my:true});
  assert.equal(w.update(),null);run();assert.equal(c.memory.role,'defender');
});

test('a lost site retains its post, while loss of ownership or an armed raid redirects reinforcement',()=>{
  const w=claim(),{h,remote}=w;
  const req=w.update();
  const c=defender(w,req.body,'post',remote);
  Object.assign(c.memory,{role:req.role,targetRoom:req.targetRoom});
  remote.objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[];
  h.Memory.enclave.intel[remote.room.name].claimSurvey={site:{x:20,y:20}};
  c.pos=position(19,20,remote.room.name);
  h.load('defense.guard').run(c,h.Memory.enclave);
  assert.equal(c.memory.task,'GUARD_FIRST_SPAWN');assert.equal(c.calls.length,0);
  enemy(w,remote,['attack','move']);
  c.ticksToLive=10;
  require('./defense-fixture').staff(h,w.home);
  assert.equal(w.update()?.role,'defender');
  remote.controller.my=false;
  h.load('defense.guard').run(c,h.Memory.enclave);
  assert.equal(c.memory.role,'defender');
});

test('the guard pursues the closest threat to the spawn while firing at an available target',()=>{
  const w=claim(),{h,remote,site}=w;
  const req=w.update();
  const c=defender(w,['ranged_attack','move'],'guard',remote);
  Object.assign(c.memory,{role:req.role,targetRoom:req.targetRoom});
  c.pos=position(30,20,remote.room.name);
  const threat=enemy(w,remote,['move'],{id:'scout',pos:position(12,20,remote.room.name)});
  const decoy=enemy(w,remote,['attack','move'],{id:'decoy',pos:position(32,20,remote.room.name)});
  const hostiles=remote.objects[h.constants.FIND_HOSTILE_CREEPS];
  hostiles.push(threat);
  const next=position(29,20,remote.room.name);
  function observePursuit(incomplete){
    h.context.PathFinder.search=(origin,goal,options)=>{
      assert.equal(goal.pos,threat.pos);
      assert.equal(options.maxRooms,1);
      const costs=options.roomCallback(remote.room.name);
      assert.equal(costs.get(site.pos.x,site.pos.y),255);
      for(const [x,y] of [[0,20],[20,0],[49,20],[20,49]])assert.equal(costs.get(x,y),255);
      return {path:[next],incomplete};
    };
    c.calls=[];
    h.load('defense.guard').run(c,h.Memory.enclave);
    assert.ok(c.calls.some(a=>a.action==='rangedAttack'&&a.target===decoy));
    assert.equal(c.calls.some(a=>a.action==='path'&&a.path[0]===next),!incomplete);
  }
  observePursuit(false);
  w.reset();hostiles.reverse();
  observePursuit(true);
});

test('a covered claim leaves a free spawn to guard another towerless expansion',()=>{
  const w=claim(),{h,home,remote}=w;
  const colony=h.addRoom('W3N1');
  const guard=defender(w,['ranged_attack','move'],'on-duty',remote);
  Object.assign(guard.memory,{role:'spawnGuard',targetRoom:remote.room.name});
  const snapshot=r=>h.load('colony.snapshot').create(r.room);
  const colonies=[home,remote,colony].map(snapshot);
  const plan=()=>h.load('defense.guard').plan(colonies,h.Memory.enclave);
  const request=plan();
  assert.equal(request?.targetRoom,colony.room.name);
  assert.equal(request.sponsor,colony.room.name);
  colony.objects[h.constants.FIND_STRUCTURES].push({structureType:'tower',my:true});
  assert.equal(plan(),undefined);
  colony.objects[h.constants.FIND_STRUCTURES].pop();
  assert.equal(plan()?.targetRoom,colony.room.name);
});

test('a wounded expansion guard fires while withdrawing from an armed intruder and keeps the spawn site clear',()=>{
  const w=claim(),{h,remote,site}=w;
  const c=defender(w,['move','move','ranged_attack','ranged_attack'],'post',remote);
  Object.assign(c.memory,{role:'spawnGuard',targetRoom:remote.room.name});
  c.hits=380;c.body[0].hits=80;c.pos=position(19,20,remote.room.name);
  const attacker=enemy(w,remote,['attack','move'],{pos:position(18,20,remote.room.name)});
  const next=position(20,21,remote.room.name);
  h.context.PathFinder.search=(origin,goals,opts)=>{
    assert.equal(opts.flee,true);assert.equal(opts.roomCallback(remote.room.name).get(site.pos.x,site.pos.y),255);
    return {path:[next],incomplete:false};
  };
  h.load('defense.guard').run(c,h.Memory.enclave);
  assert.ok(c.calls.some(call=>call.action==='rangedAttack'&&call.target===attacker));
  assert.ok(c.calls.some(call=>call.action==='path'&&call.path[0]===next));
});

function stranded(){
  const w=claim(),{h,remote}=w;
  w.observe();
  const c=defender(w,['move','ranged_attack'],'traveler');
  Object.assign(c.memory,{role:'spawnGuard',targetRoom:remote.room.name});
  c.ticksToLive=1200;
  let searches=0;
  function fail(){
    h.context.PathFinder.search=()=>{searches++;return {incomplete:true,path:[position(21,20,c.room.name)]};};
  }
  fail();
  const run=()=>h.load('defense.guard').run(c,h.Memory.enclave);
  return {...w,c,run,fail,count:()=>searches};
}

test('unchanged failed guard trips back off through resets and retry successfully',()=>{
  const w=stranded(),{h,c}=w;
  for(let i=0;i<30;i++){
    if(i===2){w.reset();w.fail();}
    w.run();h.persistMemory();h.Game.time++;
  }
  assert.equal(w.count(),3); // 0, 5, 15. Next retry at 35.
  assert.equal(c.calls.length,0);
  assert.equal(c.memory.moveReason,'NO_COMPLETE_ROUTE');
  h.Game.time+=5;w.reset();w.run();
  assert.equal(c.memory.moveReason,'FOLLOW_ROUTE');
  assert.equal(c.memory.guardRetry,undefined);
});

test('post changes, displacement and armed contact wake a waiting guard immediately',()=>{
  const w=stranded(),{h,c,site,remote}=w;
  w.run();h.Game.time++;site.pos=position(24,21,remote.room.name);w.run();
  assert.equal(w.count(),2);
  h.Game.time++;c.pos=position(15,12,c.room.name);w.run();
  assert.equal(w.count(),3);
  h.Game.time++;enemy(w,remote);w.run();
  assert.equal(w.count(),4);
  h.Game.time++;remote.controller.my=false;w.run();
  assert.equal(c.memory.role,'defender');assert.equal(c.memory.guardRetry,undefined);
});

test('repeated failed transit permits a local guard without another stranded remote order',()=>{
  const w=stranded(),{h,remote,home}=w;
  const plan=()=>h.load('defense.guard').plan([home,remote].map(r=>h.load('colony.snapshot').create(r.room)),h.Memory.enclave);
  for(let i=0;i<16;i++){w.run();h.Game.time++;}
  assert.equal(plan(),undefined);
  remote.objects[h.constants.FIND_STRUCTURES]=[remote.spawn];
  h.Game.spawns[remote.spawn.name]=remote.spawn;
  remote.room.energyAvailable=remote.room.energyCapacityAvailable=300;
  assert.equal(plan()?.sponsor,remote.room.name);
  const local=defender(w,['move','ranged_attack'],'local',remote);
  Object.assign(local.memory,{role:'spawnGuard',targetRoom:remote.room.name});
  local.ticksToLive=1200;
  assert.equal(plan(),undefined);
});

test('a stale failure cannot bypass a traveling guard after displacement or a changed post',()=>{
  const w=stranded(),{h,c,remote,site}=w;
  remote.objects[h.constants.FIND_STRUCTURES]=[remote.spawn];
  h.Game.spawns[remote.spawn.name]=remote.spawn;
  remote.room.energyAvailable=remote.room.energyCapacityAvailable=300;
  const plan=()=>h.load('defense.guard').plan([w.home,remote].map(r=>h.load('colony.snapshot').create(r.room)),h.Memory.enclave);
  for(let i=0;i<16;i++){w.run();h.Game.time++;}
  assert.equal(plan()?.sponsor,remote.room.name);
  const origin=c.pos;
  c.pos=position(21,21,c.room.name);
  assert.equal(plan(),undefined);
  c.pos=origin;
  site.pos=position(30,30,remote.room.name);
  assert.equal(plan(),undefined);
});

test('a short-lived guard stuck at home cannot trigger a duplicate trip from that spawn',()=>{
  const w=stranded(),{h,c}=w;
  for(let i=0;i<16;i++){w.run();h.Game.time++;}
  c.ticksToLive=20;
  assert.equal(w.update(),null);
});
