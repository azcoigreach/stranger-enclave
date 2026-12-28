'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness,store}=require('./harness');
function scenario(){
 const h=harness(),home=h.addRoom('W3N3',{level:5}),child=h.addRoom('W2N3');
 delete h.Game.spawns[child.spawn.name];home.room.storage={my:true,store:store(90000,1e6)};
 const m=h.load('core.memory').initialize();h.Game.gcl={level:2};
 for(const r of [home,child]){m.intel[r.room.name]={lastSeen:1,kind:'owned',owner:'test',exits:[r===home?child.room.name:home.room.name]};m.colonies[r.room.name]={};}
 m.intel[child.room.name].claimSurvey={tick:1,site:{x:21,y:23}};
 m.claimMission={home:home.room.name,target:child.room.name,id:'funded',phase:'support',remaining:15000,spawnTicks:90};
 const update=()=>h.load('expansion.bootstrap').update(h.Memory.enclave);
 const request=()=>h.load('expansion.bootstrap').request(h.load('colony.snapshot').create(home.room),h.Memory.enclave);
 return {h,home,child,m,update,request};
}
test('owned child resumes one legal site, replaces a lost pioneer and pauses dispatch on a blocked route',()=>{
 const w=scenario();w.update();assert.equal(w.child.room.siteCalls.length,1);
 w.child.objects[w.h.constants.FIND_MY_CONSTRUCTION_SITES]=[{structureType:'spawn',progress:250}];
 const p=w.h.addWorker(w.child.room,'builder');Object.assign(p.memory,{missionId:'funded',role:'pioneer'});
 w.h.reset();w.update();assert.equal(w.child.room.siteCalls.length,1);assert.equal(w.request().role,'supply');
 delete w.h.Game.creeps[p.name];assert.equal(w.request().role,'pioneer');
 w.h.Memory.enclave.intel.W2N3.unsafeUntil=50;w.update();assert.equal(w.request(),null);
 assert.equal(w.h.Memory.enclave.claimMission.child.reason,'SUPPLY_ROUTE_BLOCKED');
});
test('handoff needs completed local miner, upkeep, attributable hauling and sponsor reserve',()=>{
 const w=scenario();w.h.Game.spawns[w.child.spawn.name]=w.child.spawn;
 w.update();let stage=w.m.claimMission.child;
 stage.miners=['miner'];stage.haulers=['haul'];const haul=w.h.addWorker(w.child.room,'haul');haul.memory.role='hauler';
 const miner=w.h.addWorker(w.child.room,'new');miner.memory.role='miner';miner.spawning=true;
 stage.replacement=miner.name;stage.replacementCost=250;stage.replacementBank=275;
 w.child.controller.id='controller';w.child.room.getEventLog=()=>[{event:5,objectId:'miner',data:{amount:10}},{event:12,objectId:'haul',data:{amount:25,targetId:w.child.spawn.id,resourceType:'energy'}},{event:9,objectId:miner.id,data:{energySpent:1}}];
 w.h.Game.time++;w.update();w.update();assert.equal(stage.localHarvest,10);assert.equal(stage.localBank,25);assert.ok(w.m.claimMission);
 miner.spawning=false;w.home.room.storage.store.energy=49999;w.update();assert.ok(w.m.claimMission);
 w.home.room.storage.store.energy=50001;w.update();assert.equal(w.m.claimMission,undefined);assert.equal(w.m.colonies.W2N3.independence.cost,250);
 w.h.load('expansion.mission').update(w.m);assert.equal(w.m.claimMission,undefined);
});

test('exhausted support spawn time requires fresh headroom and a funded reserve for the extra wave',()=>{
 const w=scenario();w.update();const m=w.m.claimMission;m.spawnTicks=0;
 w.home.room.storage.store.energy=50000+m.remaining;
 assert.equal(w.request(),null);
 w.home.room.storage.store.energy+=600;
 assert.equal(w.request().role,'pioneer');
});

test('an imported supply load cannot be counted as a local hauler delivery',()=>{
 const w=scenario();w.h.Game.spawns[w.child.spawn.name]=w.child.spawn;
 const hauler=w.h.addWorker(w.child.room,'haul');hauler.memory.role='hauler';
 const carrier=w.h.addWorker(w.child.room,'freight',50);Object.assign(carrier.memory,{role:'supply',missionId:'funded',home:'W3N3'});
 w.update();assert.equal(carrier.calls.some(c=>c.action==='transfer' && c.target===hauler),false);
});

test('a marginal independent child reports its continuing local energy deficit',()=>{
 const w=scenario();const rec=w.m.colonies.W2N3;rec.independence={};
 rec.economy={lastWindow:{ticks:300,harvested:300,upgradeEnergy:600}};
 const worker=w.h.addWorker(w.child.room,'worker');
 const colony=w.h.load('colony.snapshot').create(w.child.room);
 w.h.load('expansion.bootstrap').supportNeeds(colony,rec);
 assert.equal(rec.independence.importNeedPerTick,1+200/1500);
 rec.economy.lastWindow.harvested=2000;w.h.load('expansion.bootstrap').supportNeeds(colony,rec);
 assert.equal(rec.independence.importNeedPerTick,0);
});

test('supply funding requires a viable empty return and cargo retreats on lost admission',()=>{
  const {h,home,child,m,update}=scenario(),{position}=require('./harness');
  home.room.storage.pos=position(24,24,home.room.name);
  const c=h.addWorker(home.room,'supply');
  Object.assign(c.memory,{role:'supply',missionId:'funded',targetRoom:child.room.name});
  const run=()=>h.load('expansion.bootstrap').run(c,h.Memory.enclave);
  const exits={W3N3:{3:'W2N3'},W2N3:{}};
  h.Game.map.describeExits=n=>exits[n];
  h.Game.map.findRoute=(a,b)=>[{room:b,exit:a==='W3N3'?3:7}];
  h.context.PathFinder.search=(from,{pos})=>({incomplete:false,path:[position(22,22,pos.roomName)]});
  update();run();assert.equal(c.calls.length,0);assert.equal(m.claimMission.remaining,15000);
  exits.W2N3[7]='W3N3';run();assert.equal(c.calls[0].action,'withdraw');
  assert.equal(m.claimMission.remaining,14950);
  h.Game.time++;c.store.energy=50;c.calls=[];h.reset();
  h.Memory.enclave.intel.W2N3.npc=true;run();
  assert.equal(c.calls[0].action,'transfer');assert.equal(c.calls[0].target,home.room.storage);
  assert.equal(h.Memory.enclave.claimMission.child.delivered,0);
});

test('supply at the child must recheck the empty return before handing off a load',()=>{
  const {h,home,child,m,update}=scenario(),{position}=require('./harness');
  home.room.storage.pos=position(24,24,home.room.name);
  const c=h.addWorker(child.room,'carrier',50),p=h.addWorker(child.room,'builder');
  Object.assign(c.memory,{role:'supply',home:home.room.name,missionId:'funded',targetRoom:child.room.name});
  Object.assign(p.memory,{role:'pioneer',missionId:'funded'});
  const exits={W3N3:{3:'W2N3'},W2N3:{7:'W3N3'}};
  h.Game.map.describeExits=n=>exits[n];
  h.Game.map.findRoute=(a,b)=>[{room:b,exit:a==='W3N3'?3:7}];
  h.context.PathFinder.search=(from,{pos})=>({incomplete:false,path:[position(22,22,pos.roomName)]});
  update();const run=()=>h.load('expansion.bootstrap').run(c,m);
  delete exits.W2N3[7];run();
  assert.equal(c.calls.length,0);assert.equal(m.claimMission.child.delivered,0);
  exits.W2N3[7]=home.room.name;h.Game.time++;run();
  assert.equal(c.calls[0].action,'transfer');assert.equal(c.calls[0].target,p);
});
