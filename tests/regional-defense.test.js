'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,position,store}=require('./harness');
const {enemy}=require('./defense-fixture');
const parts=(n,type)=>Array(n).fill(type);
function incident(){
  const h=harness(),name='E42S19',home=h.addRoom(name,{level:6});
  h.Game.time=79980703;
  const sponsors=['E42S18','E43S18','E41S19','E41S18','E42S17'].map((n,i)=>{
    const s=h.addRoom(n,{level:6});
    s.room.energyAvailable=s.room.energyCapacityAvailable=[2300,2281,1800,1800,1650][i];
    return s;
  });
  home.spawn.spawning={name:'hauler',remainingTime:20};
  home.room.energyAvailable=home.room.energyCapacityAvailable=2300;
  home.room.storage={id:'bank',structureType:'storage',my:true,pos:position(24,25,name),store:store(102198,1000000)};
  const fire=[];
  const towers=[[42,20,241],[36,14,0]].map(([x,y,n])=>({id:'tower'+x,my:true,isActive:()=>true,
    structureType:'tower',pos:position(x,y,name),store:store(n,1000),attack(c){fire.push(c.id);return 0;}}));
  home.objects[1].push(home.room.storage,...towers);
  const attacker=enemy({h},home,[...parts(16,'tough'),...parts(25,'move'),...parts(3,'ranged_attack'),...parts(4,'work'),'attack','attack'],
    {id:'attacker',pos:position(42,19,name),ticksToLive:1040});
  const healer=enemy({h},home,[...parts(25,'move'),...parts(25,'heal')],{id:'healer',pos:position(31,35,name),ticksToLive:1040});
  home.objects[4]=[attacker,healer];
  h.load('core.memory').initialize();
  const snap=r=>h.load('colony.snapshot').create(r.room);
  function update(){
    const m=h.Memory.enclave;
    for(const r of Object.values(h.Game.rooms))h.load('territory.intel').observe(r,m);
    h.load('defense.dispatch').update([home,...sponsors].map(snap),m);
    h.load('defense.basic').run(snap(home));
    return m.defense.rooms[name];
  }
  return {h,home,name,sponsors,attacker,healer,fire,towers,update,snap};
}
test('#151 exposed attacker at range one with healer sixteen tiles away',()=>{
  const w=incident();
  w.update();w.fire.length=0;w.h.Game.time=79981162;
  const s=w.update();
  assert.equal(s.since,79980703);
  assert.equal(w.fire[0],'attacker',JSON.stringify(s));
  assert.equal(s.mode,'tower');
  assert.equal(s.request,undefined);
});
test('#151 distributor funds empty tower before topping up the nearer listed tower',()=>{
  const w=incident(),d=w.h.addWorker(w.home.room,'distribution',50);
  d.memory.role='distributor';
  w.update();
  w.h.load('economy.hauler').run(d,w.snap(w.home),w.h.Memory.enclave.block,new Map());
  assert.equal(d.calls[0].target.id,'tower36');
});

const {staff,defender}=require('./defense-fixture');
function pair(){
  const w=incident(),{h,home,name,sponsors}=w;
  for(const tower of w.towers)tower.store.energy=0;
  const a=enemy(w,home,[...parts(9,'tough'),...parts(10,'move'),'ranged_attack'],{id:'a',pos:position(23,25,name)});
  const b=enemy(w,home,[...parts(10,'move'),...parts(10,'heal')],{id:'b',pos:position(22,25,name)});
  home.objects[4]=[a,b];
  for(const r of sponsors.slice(0,2)){
    staff(h,r);h.Memory.enclave.colonies[r.room.name]={};
  }
  const path=()=>{h.context.PathFinder.search=(origin,goal)=>({path:[goal.pos],incomplete:false,cost:90});};
  path();
  const next=()=>{h.Game.time++;h.reset();path();return w.update();};
  function spawn(r){
    const m=h.Memory.enclave;
    h.load('economy.spawn').run(w.snap(r),m,m.colonies[r.room.name]);
    const call=r.spawn.calls.at(-1);
    assert.equal(call.opts.memory.role,'defender');
    if(!r.spawn.result)r.spawn.spawning={name:call.name,remainingTime:3*call.body.length};
    return call;
  }
  return {...w,a,b,next,spawn};
}

test('focus updates adjacent, ranged and boosted healing and funded kill time each tick',()=>{
  const w=incident();
  const assess=()=>{w.h.Game.time++;return w.update().focus;};
  assert.equal(assess().kill,9);
  w.healer.pos=position(41,19,w.name);
  assert.equal(assess().heal,300);
  assert.equal(assess().kill,17);
  w.healer.pos=position(39,19,w.name);
  assert.equal(assess().heal,100);
  w.healer.body.at(-1).boost='XLHO2';
  assert.equal(assess().heal,112);
  w.healer.body.at(-1).hits=0;
  assert.equal(assess().heal,96);
  w.towers[0].store.energy=1;
  assert.equal(assess().kill,null);
  w.towers[1].store.energy=290;
  assert.equal(assess().fire,570);
});

test('a funded kill on a healer is preferred to ineffective fire on its patient',()=>{
  const w=incident();
  w.healer.pos=position(41,19,w.name);
  w.healer.hits=500;w.healer.body.forEach((p,i)=>p.hits=i<45?0:100);
  w.towers[0].store.energy=20;
  assert.equal(w.update().focus.id,'healer');
  assert.deepEqual(w.fire,['healer']);
});

test('busy home and powerful healer cause two independent spawn intents and survive reset',()=>{
  const w=pair(),{h,sponsors}=w;
  const s=w.update();
  assert.equal(s.focus.heal,120);assert.equal(s.requests.length,2);
  assert.equal(s.rejected[w.name],'NO_IDLE_SPAWN');
  const calls=sponsors.slice(0,2).map(w.spawn);
  const damage=calls.map(c=>c.body.filter(p=>p==='ranged_attack').length*10);
  assert.ok(damage.every(d=>d<=120)&&damage[0]+damage[1]>120);
  assert.equal(s.spawned,2);assert.equal(s.requests.length,0);
  const cost=calls.reduce((n,c)=>n+h.load('defense.threat').cost(c.body),0);
  assert.equal(s.spent,cost);
  const reset=w.next();
  assert.equal(reset.reason,'COMBINED_COVER');
  assert.equal(new Set(reset.assigned).size,2);assert.equal(reset.request,undefined);
  assert.equal(reset.spent,cost);
  h.load('reporting.console').install();
  const before=JSON.stringify(h.Memory);
  const report=h.context.defenseReport(w.name)[0];
  assert.equal(report.duration,1);assert.equal(report.responders.length,2);
  assert.ok(report.responders.every(c=>c.eta>=90&&c.state==='pending'));
  assert.equal(JSON.stringify(h.Memory),before);
});

test('rejected second spawn is unpaid and reissued alongside one pending body',()=>{
  const w=pair(),[first,second]=w.sponsors;
  const s=w.update(),call=w.spawn(first);
  second.spawn.result=-6;
  w.spawn(second);
  assert.equal(s.spawned,1);assert.equal(s.spent,w.h.load('defense.threat').cost(call.body));
  assert.equal(s.rejected[second.room.name],'SPAWN_ERROR_-6');
  const retry=w.next();
  assert.equal(retry.requests.length,1);assert.equal(retry.request.sponsor,second.room.name);
  assert.deepEqual([...retry.assigned],[call.name]);
  second.spawn.result=0;w.spawn(second);
  assert.equal(retry.spawned,2);
  first.spawn.spawning=null;w.h.Game.time+=100;
  const lost=w.next();
  assert.equal(lost.losses,1);assert.equal(lost.request,undefined);
  assert.equal(lost.reason,'INCIDENT_BUDGET_EXHAUSTED');
});

test('an approaching fighter stages, engages alongside its partner, then releases after clearance',()=>{
  const w=pair(),{h,home,name,sponsors}=w;
  const body=[...parts(9,'move'),...parts(8,'ranged_attack'),'heal'];
  const c=defender(w,body,'approaching',sponsors[0]);
  c.memory.home=sponsors[0].room.name;c.memory.defenseRoom=name;
  const state=w.update();
  assert.equal(state.requests.length,1);assert.deepEqual([...state.assigned],[c.name]);
  h.load('defense.roles').run(c,h.Memory.enclave);
  assert.ok(c.calls.some(i=>i.action==='path'));
  const partner=defender(w,body,'partner',home);
  c.room=home.room;c.pos=position(25,25,name);partner.pos=position(26,25,name);
  const arrived=w.next();
  assert.equal(arrived.request,undefined);assert.equal(arrived.assigned.length,2);
  for(const fighter of [c,partner]){
    h.load('defense.roles').run(fighter,h.Memory.enclave);
    assert.ok(fighter.calls.some(i=>i.action==='rangedAttack'&&i.target===w.a));
  }
  home.objects[4]=[];
  for(let tick=0;tick<26;tick++)w.next();
  h.load('defense.roles').run(c,h.Memory.enclave);
  assert.equal(c.memory.task,'DEFENSE_RESERVE');assert.equal(c.memory.defenseRoom,undefined);
});

test('finite tower bank combines with local ranged fire to overcome healing',()=>{
  const w=pair(),{h,home,name}=w;
  w.towers[0].pos=position(45,45,name);
  w.towers[0].store.energy=200;
  const c=defender(w,[...parts(9,'move'),...parts(8,'ranged_attack'),'heal'],'cover');
  c.pos=position(25,25,name);
  const s=w.update();
  assert.equal(s.focus.fire,150);assert.equal(s.focus.kill,null);
  assert.deepEqual([...s.assigned],[c.name]);assert.equal(s.request,undefined);
  h.load('defense.roles').run(c,h.Memory.enclave);
  assert.equal(w.fire[0],w.a.id);assert.equal(c.calls.find(i=>i.action==='rangedAttack').target,w.a);
  w.towers[0].store.energy=10;
  assert.equal(w.next().requests.length,1);
});

test('two simultaneous owned incidents never allocate a sponsor or defender twice',()=>{
  const w=pair(),other=w.sponsors[2];
  enemy(w,other,['ranged_attack','move'],{id:'second',pos:position(15,12,other.room.name)});
  const one=w.update(),two=w.h.Memory.enclave.defense.rooms[other.room.name];
  const all=[...one.requests||[],...two.requests||[]];
  assert.ok(all.length);
  assert.equal(new Set(all.map(r=>r.sponsor)).size,all.length);
  assert.ok(all.every(r=>r.sponsor!==other.room.name));
  assert.ok(Object.values(one.rejected).includes('COMMITTED')||Object.values(two.rejected).includes('COMMITTED'));
});

test('expiry, blocked paths and overwhelming healing reject expenditure before routing or spawning',()=>{
  const w=pair();
  let paths=0;
  w.h.context.PathFinder.search=()=>{paths++;return {path:[],incomplete:true};};
  w.a.ticksToLive=40;
  assert.equal(w.update().reason,'TOO_LATE_TO_REINFORCE');assert.equal(paths,0);
  w.a.ticksToLive=1000;
  w.b.body=parts(25,'heal').map(type=>({type,hits:100}));
  w.h.Game.time++;
  assert.equal(w.update().request,undefined);assert.equal(paths,0);
  w.b.body.splice(10);w.h.Game.time++;
  const blocked=w.update();
  assert.equal(blocked.request,undefined);assert.ok(paths>0);
  assert.equal(blocked.rejected[w.sponsors[0].room.name],'NO_ROUTE');
  assert.equal(w.next().requests.length,2);
});

test('emergency storage pickup, interrupted transfer, accepted delivery and normal release',()=>{
  const w=incident(),{h,home,name,towers}=w;
  const c=h.addWorker(home.room,'relief');c.memory.role='hauler';
  c.memory.sourceId=home.objects[2][0].id;
  w.update();
  function run(){
    const colony=w.snap(home),held=new Set(),reservations=new Map();
    h.load('defense.supply').run(colony,h.Memory.enclave,reservations,held);
    return {colony,held,reservations};
  }
  assert.ok(run().held.has(c.name));
  assert.equal(c.calls.at(-1).action,'withdraw');assert.equal(c.calls.at(-1).target,home.room.storage);
  c.store.energy=50;c.pos=position(36,15,name);c.actionResults.transfer=-6;
  h.Game.time++;
  assert.equal(run().reservations.size,0);
  c.actionResults.transfer=0;
  h.Game.time++;
  const {colony,reservations}=run();
  assert.equal(reservations.get(towers[1].id),50);
  assert.equal(c.calls.at(-1).target,towers[1]);
  const f=h.load('defense.focus').assess(colony,h.Memory.enclave.intel[name].hostiles).ranked[0].focus;
  assert.equal(f.towers[1].incoming,50);assert.equal(f.fire,600);
  home.objects[4]=[];h.Game.time++;
  h.load('economy.hauler').run(c,w.snap(home),h.Memory.enclave.block,new Map());
  assert.equal(c.memory.task,'HAUL_DELIVER');
});

test('endangered miners seek cover while a rampart protects workers on its tile',()=>{
  const w=incident(),{h,home,name}=w;
  const c=h.addWorker(home.room,'miner');c.memory.role='miner';c.pos=position(43,19,name);
  w.update();
  h.context.PathFinder.search=()=>({path:[position(44,19,name)],incomplete:false});
  assert.ok(h.load('defense.civilian').run(c,h.Memory.enclave));
  assert.ok(c.calls.some(i=>i.action==='path'));
  home.objects[1].push({structureType:'rampart',my:true,pos:c.pos});
  assert.equal(h.load('defense.civilian').run(c,h.Memory.enclave),false);
});

test('a dry tower gets emergency energy without starving an idle recovery spawn',()=>{
  const w=incident(),{h,home,towers}=w;
  home.spawn.spawning=null;home.spawn.store.energy=home.room.energyAvailable=0;
  const d=h.addWorker(home.room,'recovery',100);
  d.memory.role='distributor';
  const reservations=new Map([[towers[1].id,150]]);
  h.load('economy.hauler').run(d,w.snap(home),h.Memory.enclave.block,reservations);
  assert.equal(d.calls[0].target.id,home.spawn.id);
});

test('unreachable sponsors share the search limit, including failed attempts',()=>{
  const w=pair(),{h,sponsors}=w;
  for(const name of ['E41S17','E43S17','E44S17','E44S18'])sponsors.push(h.addRoom(name,{level:6}));
  for(const r of sponsors.slice(2)){
    staff(h,r);r.room.energyAvailable=r.room.energyCapacityAvailable=2300;
  }
  let routes=0;
  h.context.PathFinder.search=()=>{routes++;return {incomplete:true,path:[]};};
  assert.equal(w.update().request,undefined);
  assert.ok(routes>0&&routes<=h.load('core.config').defense.maxSponsors,String(routes));
});

test('a failed route is retried early after a corridor structure disappears',()=>{
  const w=pair(),{h}=w;
  let calls=0;
  h.context.PathFinder.search=()=>{calls++;return {incomplete:true,path:[]};};
  assert.equal(w.update().request,undefined);
  const initial=calls;
  h.Game.time++;w.update();assert.equal(calls,initial);
  h.Game.time++;w.home.objects[1].pop();
  h.context.PathFinder.search=(from,goal)=>({incomplete:false,path:[goal.pos],cost:80});
  assert.equal(w.update().requests.length,2);
});

test('critical transport preempts one sponsor while an alternative funds its place',()=>{
  const w=pair(),{h,sponsors}=w;
  staff(h,sponsors[2]);h.Memory.enclave.colonies[sponsors[2].room.name]={};
  delete h.Game.creeps['hauler-'+sponsors[0].objects[2][0].id];
  const s=w.update();
  assert.equal(s.rejected[sponsors[0].room.name],'CRITICAL_REPLACEMENT');
  assert.deepEqual(s.requests.map(r=>r.sponsor).sort().join(','),sponsors.slice(1,3).map(r=>r.room.name).sort().join(','));
});

test('a destroyed spawn still receives help and expiring tower support cannot justify a melee chase',()=>{
  const w=pair(),{h,towers,a,home}=w;
  delete h.Game.spawns[home.spawn.name];
  home.objects[1]=home.objects[1].filter(s=>s!==home.spawn);
  towers[0].store.energy=10;towers[0].pos=position(a.pos.x,a.pos.y+1,w.name);
  const s=w.update();
  assert.equal(s.requests.length,2);
  assert.ok(s.requests.every(r=>!r.body.includes('attack')));
});

test('a second tower saves its shot when the first already covers the kill',()=>{
  const w=incident();
  w.towers[1].store.energy=100;
  const e=enemy(w,w.home,['attack','move'],{pos:position(42,19,w.name)});
  w.update();
  assert.deepEqual(w.fire,[e.id]);
});

test('healthy support follows and heals the adjacent fighter while it fires',()=>{
  const w=pair(),{h,home,name,a}=w;
  // No affordable reinforcements. A 130-damage archer needs a medic to
  // withstand 10 damage per tick for 200 ticks through 120 healing.
  for(const r of w.sponsors)r.spawn.spawning={name:'other-'+r.room.name};
  const archer=defender(w,[...parts(13,'move'),...parts(13,'ranged_attack')],'archer',home);
  const medic=defender(w,['move','heal'],'medic',home);
  archer.pos=position(26,25,name);medic.pos=position(27,25,name);
  h.context.PathFinder.search=()=>({path:[position(26,24,name)],incomplete:false,cost:2});
  archer.hits-=10;archer.body[0].hits-=10;
  const state=w.update();
  assert.equal(state.reason,'COMBINED_COVER');
  assert.equal(state.rally,false);
  for(const actor of [archer,medic])h.load('defense.roles').run(actor,h.Memory.enclave);
  assert.ok(archer.calls.some(i=>i.action==='rangedAttack'&&i.target===a));
  assert.ok(medic.calls.some(i=>i.action==='heal'&&i.target===archer));
  assert.equal(medic.calls.some(i=>i.action==='attack'),false);
  delete h.Game.creeps.medic;
  assert.equal(w.next().reason,'PROTECT_ASSETS');
});

test('owned defense can use 25 ranged parts and never routes against an impossible heal ceiling',()=>{
  const w=pair(),{h,b}=w;
  const builds=h.load('defense.force').choices(5000,10,false);
  assert.ok(builds.some(c=>c.profile.ranged===250&&c.body.length===50));
  b.body=parts(25,'heal').map(type=>({type,hits:100}));
  defender(w,['move','ranged_attack'],'small',w.sponsors[0]);
  let searches=0;
  h.context.PathFinder.search=()=>{searches++;return {incomplete:true,path:[]};};
  for(let tick=0;tick<5;tick++){
    assert.equal(w.update().reason,'PROTECT_ASSETS');h.Game.time++;
  }
  assert.equal(searches,0);
});

test('military cutoff and arbitration do not charge a request taken by a critical miner',()=>{
  const w=pair(),{h,sponsors}=w;
  const s=w.update(),r=sponsors[0];
  h.load('economy.production').request=()=>({role:'miner',priority:2,body:['work','move'],reason:'SOURCE_WORK_DEFICIT'});
  h.load('economy.spawn').run(w.snap(r),h.Memory.enclave,h.Memory.enclave.colonies[r.room.name]);
  assert.equal(r.spawn.calls.at(-1).opts.memory.role,'miner');
  assert.equal(s.rejected[r.room.name],'SOURCE_WORK_DEFICIT');
  assert.equal(s.spent,0);assert.equal(s.spawned,0);
  h.Game.time+=1501;
  const expired=w.next();
  assert.equal(expired.reason,'INCIDENT_BUDGET_EXHAUSTED');
  assert.equal(expired.request,undefined);
});

test('new attack on a donor recalls its defender and prevents further exports',()=>{
  const w=pair(),{h,sponsors}=w;
  const r=sponsors[0],c=defender(w,[...parts(10,'move'),...parts(9,'ranged_attack'),'heal'],'near',r);
  c.memory.home=r.room.name;
  assert.ok(w.update().assigned.includes(c.name));
  const run=()=>{
    const m=h.Memory.enclave,assignments=h.load('core.assignments');
    h.load('defense.roles').run(c,m,{assignments:assignments.create(m)});
    return assignments.report(c.name);
  };
  const outbound=run();
  assert.equal(outbound.job.target,w.name);
  assert.equal(outbound.lastArrival,undefined);
  assert.ok(c.calls.some(a=>a.path?.at(-1).roomName===w.name));
  c.calls=[];
  const raider=enemy(w,r,['ranged_attack','move'],{id:'intruder',pos:position(23,24,r.room.name)});
  const s=w.next();
  assert.ok(!s.assigned.includes(c.name));
  assert.equal(c.memory.defenseRoom,r.room.name);
  assert.equal(s.rejected[r.room.name],'HOME_DEFENSE_FIRST');
  assert.equal(h.Memory.enclave.defense.rooms[r.room.name].assigned.length,1);
  const recalled=run();
  assert.equal(recalled.job.target,r.room.name);
  assert.equal(recalled.lastArrival.room,r.room.name);
  assert.equal(recalled.last.reason,'PRIORITY');
  assert.ok(c.calls.some(a=>a.action==='rangedAttack'&&a.target===raider));
  assert.ok(!c.calls.some(a=>a.path?.at(-1).roomName===w.name));
});

test('one medic supports two archers through focused fire and switches to the wounded one after reset',()=>{
  const w=pair(),{h,home,name}=w;
  for(const r of w.sponsors)r.spawn.spawning={name:'busy-'+r.room.name};
  const body=[...parts(7,'move'),...parts(7,'ranged_attack')];
  const left=defender(w,body,'left',home),right=defender(w,body,'right',home);
  const medic=defender(w,['move','heal'],'medic',home);
  left.pos=position(26,24,name);right.pos=position(26,26,name);medic.pos=position(26,25,name);
  // Each archer deals 70. Together they beat 120 healing. A single enemy
  // firing for 100 ticks would overwhelm either archer without the medic.
  const state=w.update();
  assert.deepEqual([...state.assigned].sort(),['left','medic','right']);
  assert.equal(state.request,undefined);
  for(const target of [right,left]){
    for(const c of [left,right]){
      c.hits=c.hitsMax-(c===target?10:0);c.body[0].hits=c===target?90:100;c.calls=[];
    }
    medic.calls=[];
    const s=w.next();
    assert.equal(s.rally,false);
    for(const c of [left,medic,right])h.load('defense.roles').run(c,h.Memory.enclave);
    for(const c of [left,right])assert.ok(c.calls.some(i=>i.action==='rangedAttack'&&i.target===w.a));
    assert.deepEqual(medic.calls.filter(i=>i.action==='heal').map(i=>i.target.name),[target.name]);
  }
  // A separated fighter inside the staging radius must still close on the medic.
  right.pos=position(20,25,name);
  assert.equal(w.next().rally,true);
  h.load('defense.roles').run(right,h.Memory.enclave);
  assert.equal(right.memory.task,'DEFENSE_ASSEMBLE');
  assert.deepEqual({...right.memory.moveGoal},{x:26,y:25,roomName:name,range:1,tick:h.Game.time});
  w.a.body[0].type='ranged_attack';
  assert.equal(w.next().reason,'PROTECT_ASSETS');
});

test('falloff fire enables a melee intercept at a threatened spawn only through funded arrival',()=>{
  const w=pair(),{h,home,name,towers}=w;
  for(const r of w.sponsors)r.spawn.spawning={name:'busy-'+r.room.name};
  towers[0].pos=position(43,25,name);towers[0].store.energy=500;
  // 150 tower damage against 120 healing needs 67 shots. A 12-ATTACK
  // fighter can close in 45 ticks and finish while the tower still fires.
  const c=defender(w,[...parts(12,'move'),...parts(12,'attack')],'interceptor',home);
  c.pos=position(15,25,name);
  const s=w.update();
  assert.equal(s.focus.fire,150);assert.equal(s.focus.kill,null);
  assert.deepEqual([...s.assigned],[c.name]);
  h.load('defense.roles').run(c,h.Memory.enclave);
  assert.ok(c.calls.some(i=>i.action==='path'));
  towers[0].store.energy=450;
  assert.equal(w.next().assigned.length,0);
});

test('empty and partial tower loads contribute no window until a shot can actually fire',()=>{
  const w=pair(),focus=w.h.load('defense.focus');
  const tower={id:'empty',shots:0,energy:0,incoming:0,life:10,damage:600};
  assert.equal(focus.end(tower),0);
  tower.energy=4;tower.incoming=5;
  assert.equal(focus.end(tower),0);
  tower.incoming=6;
  assert.equal(focus.end(tower),2);
  tower.life=1;
  assert.equal(focus.end(tower),0);
});

test('a shared medic cannot spend the same healing on two simultaneous retaliations',()=>{
  const w=pair(),{h,a}=w;
  a.body.at(-1).type='attack';
  const profile=h.load('defense.threat').profile,target=profile(a);
  const member=(body,name)=>({profile:profile(defender(w,body,name)),eta:0});
  const fighters=['left','right'].map(n=>member(['move','move','attack','attack'],n));
  const medic=member([...parts(5,'move'),...parts(5,'heal')],'medic');
  const wins=h.load('defense.force').wins;
  const focus={heal:0,towers:[]};
  // Each fighter alone takes 30 direct and 30 retaliation. A second fighter
  // also draws 30 retaliation, which exceeds the medic's 60 and both margins.
  assert.equal(wins(focus,target,[target],[fighters[0],medic]),true);
  assert.equal(wins(focus,target,[target],[...fighters,medic]),false);
});

test('defense reports detach nested incident and hostile data from Memory across resets',()=>{
  const w=pair(),{h,name}=w;
  w.update();
  w.spawn(w.sponsors[0]); // One accepted body and one pending request.
  for(const all of [false,true]){
    if(all)h.reset();
    h.load('reporting.console').install();
    const read=()=>all?h.context.defenseReport().find(r=>r.room===name):h.context.defenseReport(name)[0];
    const before=JSON.stringify(h.Memory),report=read(),original=JSON.stringify(report);
    const assigned=report.assigned.pop();
    assert.ok(assigned);
    report.roster[0].body.length=0;
    report.focus.towers[0].energy=999;
    report.request.body.pop();
    report.requests[0].priority=99;
    report.requests.length=0;
    report.rejected[name]='changed';
    report.arrivals[assigned]=0;
    report.hostiles[0].parts.ranged_attack=99;
    assert.ok(JSON.stringify(h.Memory)===before,'editing a report changed live Memory');
    assert.equal(JSON.stringify(read()),original);
  }
});

test('tower cargo is reserved only for accepted movement or a successful transfer',()=>{
  for(const result of ['ERR_BUSY','ERR_TIRED','ERR_NO_PATH','ERR_INVALID_TARGET','OK']){
    const w=incident(),{h,home,name,towers}=w;
    towers[0].store.energy=25;
    const first=h.addWorker(home.room,'first',50),second=h.addWorker(home.room,'second',50);
    first.memory.role=second.memory.role='distributor';
    first.actionResults.transfer=h.constants.ERR_NOT_IN_RANGE;
    first.moveTo=()=>h.constants[result];
    const colony=w.snap(home),reservations=new Map([[towers[1].id,10]]);
    const deliver=c=>h.load('economy.hauler').run(c,colony,h.Memory.enclave.block,reservations);
    deliver(first);
    assert.equal(first.calls[0].target,towers[1]);
    assert.equal(first.memory.lastMove,h.constants[result]);
    const accepted=result==='OK';
    assert.equal(reservations.get(towers[1].id),accepted?60:10,result);
    // A rejected move leaves the emptier tower first in line for the next carrier.
    const target=towers[accepted?0:1];
    second.pos=position(target.pos.x,target.pos.y+1,name);
    second.actionResults.transfer=h.constants.ERR_NOT_ENOUGH_ENERGY;
    deliver(second);
    assert.equal(reservations.get(target.id),accepted?undefined:10);
    assert.equal(second.memory.lastMove,undefined);
    second.actionResults.transfer=h.constants.OK;
    deliver(second);
    assert.equal(second.calls.at(-1).target,target);
    assert.equal(reservations.get(target.id),accepted?50:60);
  }
});

function defenseReport(w){
  w.h.load('reporting.console').install();
  return w.h.context.defenseReport(w.name)[0];
}

test('a stationary reinforcement misses its original ETA, retries across resets and proves engagement by damage',()=>{
  const w=pair(),{h,home,name,sponsors}=w,start=h.Game.time;
  const body=[...parts(9,'move'),...parts(8,'ranged_attack'),'heal'];
  const c=defender(w,body,'approaching',sponsors[0]);
  c.memory.home=sponsors[0].room.name;c.memory.defenseRoom=name;
  const partner=defender(w,body,'partner',home);partner.pos=position(26,25,name);
  const actor=()=>defenseReport(w).responders.find(r=>r.name===c.name);
  const tick=()=>{
    w.update();
    for(const f of [c,partner]){f.calls.length=0;h.load('defense.roles').run(f,h.Memory.enclave);}
  };
  tick();
  assert.equal(actor().eta,45);
  assert.equal(actor().phase,'traveling');
  assert.equal(actor().expectedAt,start+45);
  const {stallTicks,blockedRetry}=h.load('core.config').defense;
  assert.ok(stallTicks>1 && stallTicks<45);
  for(let t=1;t<60;t++){
    h.Game.time++;
    if(t===21||t===stallTicks+1){
      h.reset();
      h.context.PathFinder.search=(_o,goal)=>({path:[goal.pos],incomplete:false,cost:90});
    }else h.persistMemory();
    tick();
    assert.equal(actor().phase,t<stallTicks?'traveling':'stalled');
    if(t>=stallTicks){
      assert.equal(actor().expectedAt,start+45);
      assert.equal(actor().eta,undefined);
      assert.ok(actor().retryAt>h.Game.time);
      assert.equal(c.calls.some(i=>i.action==='path'),(t-stallTicks)%blockedRetry===0);
    }
    assert.equal(defenseReport(w).request,undefined);
    assert.equal(defenseReport(w).firstDamage,undefined);
  }
  c.room=home.room;c.pos=position(25,25,name);
  h.Game.time++;tick();
  assert.equal(actor().phase,'engaged');
  assert.equal(actor().retryAt,undefined);
  assert.equal(actor().arrivedAt,start+60);
  assert.equal(defenseReport(w).firstDamage,undefined);
  home.objects[4]=[];
  home.room.getEventLog=()=>[{event:h.constants.EVENT_ATTACK,objectId:c.id,data:{targetId:w.a.id,damage:80}}];
  const quiet=w.next();
  assert.equal(quiet.firstDamage,start+60);
  assert.equal(quiet.reason,'VERIFYING_CLEARANCE');
  home.room.getEventLog=()=>[];
  for(let i=0;i<25;i++)w.next();
  const clear=defenseReport(w);
  assert.equal(clear.mode,'clear');assert.equal(clear.timeToDamage,60);
  assert.equal(clear.lastClear,start+86);
  assert.equal(clear.stalls,1);
  assert.equal(clear.responders.length,0);
  assert.equal(clear.spent+clear.losses,0);
});

test('fatigue, progress and a gap in vision do not create a traveling stall',()=>{
  const w=pair(),{h,name,sponsors}=w;
  const body=[...parts(9,'move'),...parts(8,'ranged_attack'),'heal'];
  const c=defender(w,body,'tired',sponsors[0]);
  c.memory.home=sponsors[0].room.name;c.memory.defenseRoom=name;
  defender(w,body,'partner',w.home);
  c.fatigue=3;
  for(let i=0;i<12;i++){
    h.Game.time++;w.update();h.load('defense.roles').run(c,h.Memory.enclave);
    assert.equal(defenseReport(w).responders.find(r=>r.name===c.name).phase,'traveling');
  }
  c.fatigue=0;
  for(let i=0;i<12;i++){
    c.pos=position(24,25+i,c.room.name);h.Game.time++;w.update();h.load('defense.roles').run(c,h.Memory.enclave);
  }
  h.Game.time+=50;w.update();
  assert.equal(defenseReport(w).stalls,undefined);
  assert.equal(defenseReport(w).responders.find(r=>r.name===c.name).phase,'traveling');
});

test('reports separate funded proposals from rejected and accepted spending',()=>{
  const w=pair(),s=w.update(),[a,b]=w.sponsors;
  assert.deepEqual(Array.from(defenseReport(w).proposals,p=>p.phase),['funded','funded']);
  const accepted=w.spawn(a);
  b.spawn.result=-6;w.spawn(b);
  const r=defenseReport(w);
  assert.equal(r.proposals.length,1);assert.equal(r.proposals[0].phase,'requested');
  assert.equal(r.proposals[0].reason,'SPAWN_ERROR_-6');
  assert.equal(r.responders[0].phase,'spawning');
  assert.equal(r.spent,w.h.load('defense.threat').cost(accepted.body));
  assert.equal(s.spawned,1);
  assert.equal(w.next().requests.length,1);
});

test('tower handoff counts only the accepted tower with a matching damage event',()=>{
  const w=incident(),{h,home,towers}=w;
  towers[1].store.energy=200;towers[1].attack=()=>-6;
  const s=w.update(),start=h.Game.time;
  assert.equal(s.mode,'tower');assert.equal(s.firstDamage,undefined);
  home.room.getEventLog=()=>[
    ...towers.map(t=>({event:h.constants.EVENT_ATTACK,objectId:t.id,data:{targetId:w.attacker.id,damage:100}})),
    {event:h.constants.EVENT_ATTACK,objectId:w.attacker.id,data:{targetId:towers[0].id,damage:30}}];
  h.Game.time++;h.reset();w.update();
  const r=defenseReport(w);
  assert.equal(r.towerEnergy,h.constants.TOWER_ENERGY_COST);
  assert.equal(r.timeToDamage,0);assert.equal(r.spent,0);
});

test('movement clears a stall and a wounded responder leaves the active team to recover',()=>{
  const w=pair(),{h,home,name,sponsors}=w;
  const body=[...parts(9,'move'),...parts(8,'ranged_attack'),'heal'];
  const c=defender(w,body,'approaching',sponsors[0]);
  c.memory.home=sponsors[0].room.name;c.memory.defenseRoom=name;
  defender(w,body,'partner',home);
  const step=()=>{
    h.Game.time++;w.update();h.load('defense.roles').run(c,h.Memory.enclave);
    return defenseReport(w).responders.find(r=>r.name===c.name);
  };
  for(let t=0;t<h.load('core.config').defense.stallTicks;t++)step();
  assert.equal(step().phase,'stalled');
  c.pos=position(25,24,c.room.name);
  assert.equal(step().phase,'traveling');
  c.hits=500;
  assert.equal(step().phase,'recovering');
  assert.ok(!defenseReport(w).assigned.includes(c.name));
  c.hits=c.hitsMax;
  c.room=home.room;c.pos=position(25,25,name);
  c.actionResults.rangedAttack=-6;
  assert.equal(step().phase,'onStation');
  assert.equal(defenseReport(w).firstDamage,undefined);
});

test('a funding shortage is distinct from a force that could never beat the healer',()=>{
  const w=pair();
  for(const r of [w.home,...w.sponsors])r.room.energyAvailable=0;
  const blocked=w.update();
  assert.equal(blocked.rejected[w.sponsors[0].room.name],'INSUFFICIENT_ENERGY');
  assert.equal(blocked.spent,0);
  for(const r of w.sponsors)r.room.energyAvailable=r.room.energyCapacityAvailable;
  assert.equal(w.next().requests.length,2);
});

test('an actor on the room border has arrived but is not on station yet',()=>{
  const w=pair(),{h,home,name}=w;
  const body=[...parts(9,'move'),...parts(8,'ranged_attack'),'heal'];
  const c=defender(w,body,'approaching',home);
  c.pos=position(0,25,name);
  defender(w,body,'partner',home);
  w.update();
  const responder=defenseReport(w).responders.find(r=>r.name===c.name);
  assert.equal(responder.arrivedAt,h.Game.time);
  assert.equal(responder.phase,'traveling');
});

test('a failed first sponsor releases both unspent commitments until a new plan is viable',()=>{
  const w=pair(),{h,sponsors:[first,second]}=w;
  const s=w.update(),dispatch=h.load('defense.dispatch');
  assert.equal(s.requests.length,2);
  first.spawn.result=-6;w.spawn(first);
  assert.equal(dispatch.request(w.snap(second),h.Memory.enclave),null);
  assert.equal(dispatch.request(w.snap(first),h.Memory.enclave),null);
  assert.equal(s.rejected[first.room.name],'SPAWN_ERROR_-6');
  assert.equal(s.rejected[second.room.name],'PARTNER_UNAVAILABLE');
  assert.ok(defenseReport(w).proposals.every(p=>p.phase==='requested'));
  assert.equal(s.spent,0);assert.equal(s.spawned,0);
  first.spawn.result=0;
  const retry=w.next();
  assert.equal(retry.requests.length,2);
  assert.equal(new Set(retry.requests.map(r=>r.sponsor)).size,2);
  w.spawn(second);w.spawn(first);
  assert.equal(retry.spawned,2);
});

test('a critical replacement preempts the entire unstarted pair without spending on an orphan',()=>{
  const w=pair(),{h,sponsors:[first,second]}=w;
  const s=w.update();
  h.load('economy.production').request=()=>({role:'miner',priority:2,body:['work','move'],reason:'SOURCE_WORK_DEFICIT'});
  h.load('economy.spawn').run(w.snap(second),h.Memory.enclave,h.Memory.enclave.colonies[second.room.name]);
  assert.equal(second.spawn.calls.at(-1).opts.memory.role,'miner');
  assert.equal(h.load('defense.dispatch').request(w.snap(first),h.Memory.enclave),null);
  assert.equal(s.rejected[second.room.name],'SOURCE_WORK_DEFICIT');
  assert.equal(s.rejected[first.room.name],'PARTNER_UNAVAILABLE');
  assert.equal(s.spent,0);
});

test('reports reserve each funded body once with its spawn time, energy and common arrival',()=>{
  const w=pair(),s=w.update(),r=defenseReport(w);
  assert.equal(r.proposals.length,2);
  for(const p of r.proposals){
    const req=s.requests.find(x=>x.sponsor===p.sponsor);
    assert.equal(p.spawnTicks,req.body.length*3);
    assert.equal(p.eta,req.eta);
    assert.equal(p.energy,w.h.load('defense.threat').cost(req.body));
    assert.equal(p.stageTicks,s.eta-req.eta);
  }
  w.spawn(w.sponsors[0]);
  const partial=defenseReport(w);
  assert.equal(partial.proposals.length,1);
  assert.equal(partial.spent+partial.proposals[0].energy,r.proposals.reduce((n,p)=>n+p.energy,0));
  w.home.objects[4]=[];
  const cleared=w.next();
  assert.equal(cleared.request,undefined);assert.equal(cleared.requests,undefined);
  assert.deepEqual(Array.from(defenseReport(w).proposals),[]);
});

test('a donor with an imminent miner replacement keeps its spawn free and a spare sponsor steps in',()=>{
  const w=pair(),{h,sponsors}=w,[first,second,spare]=sponsors;
  staff(h,spare);h.Memory.enclave.colonies[spare.room.name]={};
  const miner=h.Game.creeps['miner-'+first.objects[2][0].id];
  const plan=h.load('economy.demand').plan(w.snap(first),h.Memory.enclave.colonies[first.room.name]);
  const source=plan.sources.find(s=>s.id===miner.memory.sourceId);
  miner.ticksToLive=miner.body.length*3+source.travel+11;
  assert.ok(h.load('economy.production').viable(miner,source.travel));
  const s=w.update();
  assert.equal(s.rejected[first.room.name],'REPLACEMENT_WINDOW');
  assert.deepEqual(Array.from(s.requests,r=>r.sponsor).sort(),[second.room.name,spare.room.name].sort());
  first.spawn.spawning={name:'local-miner',remainingTime:5};
  assert.equal(w.next().rejected[first.room.name],'NO_IDLE_SPAWN');
});

test('the team cannot borrow healing from a late medic to survive staging under fire',()=>{
  const w=pair(),{h,home,name}=w;
  const body=[...parts(7,'move'),...parts(7,'ranged_attack')];
  const actors=[defender(w,body,'left',home),defender(w,body,'right',home),
    defender(w,['move','heal'],'medic',home)];
  actors.forEach((c,i)=>{c.pos=position(26,24+i,name);});
  const f=w.update().focus,foes=h.Memory.enclave.intel[name].hostiles;
  const team=actors.map(c=>({creep:c,profile:h.load('defense.threat').profile(c),eta:0,local:true}));
  const wins=()=>h.load('defense.force').wins(f,foes.find(p=>p.id===f.id),foes,team);
  assert.ok(wins());
  team[2].eta=60;team[2].local=false;
  assert.equal(wins(),false);
});

test('losing the only medic releases unsupported fighters and a fresh medic can take over after reset',()=>{
  const w=pair(),{h,home,name}=w;
  for(const r of w.sponsors)r.spawn.spawning={name:'busy-'+r.room.name};
  const body=[...parts(7,'move'),...parts(7,'ranged_attack')];
  const left=defender(w,body,'left',home),right=defender(w,body,'right',home);
  const medic=defender(w,['move','heal'],'medic',home);
  left.pos=position(26,24,name);right.pos=position(26,26,name);medic.pos=position(26,25,name);
  assert.equal(w.update().assigned.length,3);
  delete h.Game.creeps.medic;
  const lost=w.next();
  assert.equal(lost.assigned.length,0);assert.equal(lost.request,undefined);
  for(const c of [left,right]){
    h.load('defense.roles').run(c,h.Memory.enclave);
    assert.equal(c.memory.task,'DEFENSE_RESERVE');assert.equal(c.memory.defenseRoom,undefined);
  }
  const spare=defender(w,['move','heal'],'spare',home);spare.pos=position(26,25,name);
  const restored=w.next();
  assert.deepEqual(Array.from(restored.assigned).sort(),['left','right','spare']);
  assert.equal(restored.spent,0);
});

test('a late energy or spawn change cancels both intents and a blocked corridor prevents rebooking',()=>{
  for(const failure of ['INSUFFICIENT_ENERGY','NO_IDLE_SPAWN']){
    const w=pair(),{h,sponsors:[a,b]}=w;
    const s=w.update();
    if(failure==='INSUFFICIENT_ENERGY')a.room.energyAvailable=0;
    else a.spawn.spawning={name:'other',remainingTime:20};
    h.load('economy.spawn').run(w.snap(a),h.Memory.enclave,h.Memory.enclave.colonies[a.room.name]);
    assert.equal(s.rejected[a.room.name],failure);
    assert.equal(h.load('defense.dispatch').request(w.snap(b),h.Memory.enclave),null);
    assert.equal(s.spent,0);assert.equal(s.spawned,0);
    a.room.energyAvailable=a.room.energyCapacityAvailable;a.spawn.spawning=null;
    h.Game.time++;h.reset();
    h.context.PathFinder.search=()=>({path:[],incomplete:true});
    const blocked=w.update();
    assert.equal(blocked.request,undefined);assert.equal(blocked.rejected[a.room.name],'NO_ROUTE');
    assert.equal(w.next().requests.length,2);
  }
});

test('a second active spawn frees the donor while a disabled one cannot protect a replacement',()=>{
  const w=pair(),{h,sponsors:[first]}=w;
  const {leadTime}=h.load('economy.demand').localWorkforce(w.snap(first));
  h.Game.creeps[first.room.name+'-worker0'].ticksToLive=leadTime+2;
  let enabled=false;
  h.Game.spawns.backup={...first.spawn,id:'backup',name:'backup',isActive:()=>enabled};
  assert.equal(w.update().rejected[first.room.name],'REPLACEMENT_WINDOW');
  enabled=true;
  assert.ok(w.next().requests.some(r=>r.sponsor===first.room.name));
});

test('an unboosted reserve cannot replace a boosted archer unless its active damage is sufficient',()=>{
  const w=pair(),{h,home,name}=w;
  for(const r of w.sponsors)r.spawn.spawning={name:'busy-'+r.room.name};
  const c=defender(w,[...parts(6,'move'),...parts(5,'ranged_attack'),'heal'],'reserve',home);
  c.pos=position(25,25,name);
  assert.equal(w.update().assigned.length,0);
  for(const p of c.body)if(p.type==='ranged_attack')p.boost='XKHO2';
  assert.deepEqual(Array.from(w.next().assigned),[c.name]);
  for(const p of c.body)delete p.boost;
  assert.equal(w.next().assigned.length,0);
});

test('split hauling reserves the first required replacement but surplus CARRY leaves the spawn free',()=>{
  const w=pair(),{h,sponsors:[donor]}=w;
  const production=h.load('economy.production'),id=donor.objects[2][0].id;
  const plan={sources:[{id,reachable:true,travel:5,haulTravel:5,work:5,carry:4}]};
  const carrier=(name,ticks)=>{
    const c=h.addWorker(donor.room,name);
    Object.assign(c.memory,{role:'hauler',sourceId:id});
    c.body=['move','move','carry','carry'].map(type=>({type,hits:100}));
    c.ticksToLive=ticks+c.body.length*3+5+10;
    return c;
  };
  const miner=h.Game.creeps['miner-'+id];
  const short=carrier('short',3),long=carrier('long',90),spare=carrier('spare',60);
  const window=(...haulers)=>production.replacementWindow({workers:[miner,...haulers]},plan);
  assert.equal(window(long,short),3);
  assert.equal(window(short,spare,long),60);
  spare.body[3].hits=0;
  assert.equal(window(short,long,spare),3);
  assert.equal(window(),0);
});

test('unrelated production cannot supply a recovery worker or reserve a busy spawn for one',()=>{
  for(const role of ['engineer','defender']){
    const w=pair(),{h,sponsors:[first]}=w;
    const {leadTime}=h.load('economy.demand').localWorkforce(w.snap(first));
    h.Game.creeps[first.room.name+'-worker0'].ticksToLive=leadTime+2;
    h.Memory.creeps.unrelated={role,home:first.room.name};
    h.Game.spawns.backup={...first.spawn,id:'backup',name:'backup',spawning:{name:'unrelated',remainingTime:2}};
    assert.equal(w.update().rejected[first.room.name],'REPLACEMENT_WINDOW',role);
    h.Game.spawns.backup.spawning=null;
    assert.ok(w.next().requests.some(r=>r.sponsor===first.room.name));
  }
});

test('a damaged or partial source crew needs immediate replacement even with two idle spawns',()=>{
  const w=pair(),{h,sponsors:[first]}=w;
  const source=first.objects[2][0],id=source.id,miner=h.Game.creeps['miner-'+id],hauler=h.Game.creeps['hauler-'+id];
  const production=h.load('economy.production');
  const plan={sources:[{id,work:5,carry:5,travel:5,reachable:true}]};
  const window=()=>production.replacementWindow({workers:[miner,hauler]},plan);
  assert.ok(window()>0);
  miner.body[0].hits=0;
  assert.equal(window(),0);
  miner.body[0].hits=100;
  for(const p of hauler.body.slice(0,4))p.hits=0;
  assert.equal(window(),0);
  h.Game.spawns.backup={...first.spawn,id:'backup',name:'backup'};
  assert.equal(w.update().rejected[first.room.name],'CRITICAL_REPLACEMENT');
  for(const p of hauler.body)p.hits=100;
  assert.ok(w.next().requests.some(r=>r.sponsor===first.room.name));
});

test('only an actual local bootstrap birth counts as pending recovery coverage',()=>{
  const w=pair(),{h,sponsors:[first]}=w;
  delete h.Game.creeps[first.room.name+'-worker0'];
  h.Game.spawns.backup={...first.spawn,id:'backup',name:'backup',spawning:{name:'pending',remainingTime:2}};
  for(const pending of [{role:'engineer',home:first.room.name},{role:'bootstrap',home:w.name}]){
    h.Memory.creeps.pending=pending;
    assert.equal(w.next().rejected[first.room.name],'WORKFORCE_RECOVERY');
  }
  h.Memory.creeps.pending={role:'bootstrap',home:first.room.name};
  assert.ok(w.next().requests.some(r=>r.sponsor===first.room.name));
});
