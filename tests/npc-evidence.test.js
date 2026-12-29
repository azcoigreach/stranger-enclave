'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness,position,store}=require('./harness');

function world(name='E44S15',controller=false){
  const h=harness(),home=h.addRoom('E41S11',{level:5}),r=h.addRoom(name),k=h.constants;
  delete h.Game.spawns[r.spawn.name];
  if(!controller)delete r.room.controller;
  else{r.controller.my=false;delete r.controller.owner;}
  const structures=r.objects[k.FIND_STRUCTURES]=[];
  const ruins=r.objects[k.FIND_RUINS]=[],hostiles=r.objects[k.FIND_HOSTILE_CREEPS]=[];
  h.Game.map.describeExits=()=>({1:'E44S14',5:'E44S16'});
  h.context.EFFECT_COLLAPSE_TIMER=1002;
  h.load('core.memory').initialize();
  const observe=()=>{
    h.load('territory.intel').observe(r.room,h.Memory.enclave);
    return h.Memory.enclave.intel[name];
  };
  const add=(type,x,y,extra={})=>{
    const s={id:type+'-'+x,structureType:type,pos:position(x,y,name),...extra};
    structures.push(s);return s;
  };
  const hostile=(id,owner,part='attack')=>hostiles.push({id,pos:position(15,12,name),owner:{username:owner},
    body:[{type:part,hits:100},{type:'move',hits:100}]});
  return {h,home,name,r,structures,ruins,hostiles,add,observe,hostile};
}

test('an unguarded center remains a center through deployment, a ruined core, clearance and reoccupation',()=>{
  const {h,add,observe,structures,ruins}=world('E45S15');
  let info=observe();
  assert.equal(info.npcState.base,'center');assert.equal(info.npcState.phase,'clear');
  const core=add('invaderCore',28,24,{level:3,ticksToDeploy:30,effects:[{effect:1002,ticksRemaining:300}]});
  h.Game.time=10;info=observe();
  assert.equal(info.npcState.phase,'deploying');assert.equal(info.npcState.base,'center');
  assert.equal(info.npcState.core.deployAt,40);assert.equal(info.npcState.core.collapseAt,310);
  core.ticksToDeploy=0;h.Game.time=40;assert.equal(observe().npcState.phase,'active');
  structures.pop();ruins.push({id:'old',structure:core,pos:core.pos,ticksToDecay:240});
  h.Game.time=70;info=observe();assert.equal(info.npcState.phase,'ruins');
  assert.equal(info.npcState.coreClearedAt,70);
  assert.equal(info.npcState.ruin.decayAt,310);assert.equal(info.npcState.base,'center');
  ruins.pop();h.Game.time=310;info=observe();assert.equal(info.npcState.phase,'clear');
  assert.equal(info.npcState.clearedAt,310);
  add('invaderCore',26,23,{level:2});h.Game.time++;info=observe();
  assert.equal(info.npcState.phase,'active');assert.equal(info.npcState.base,'center');
  assert.equal(info.npcState.clearedAt,undefined);
});

test('a Keeper room retains site access, timed lairs and live defenders under a stronghold',()=>{
  const {h,add,observe,hostile,hostiles}=world();
  add('keeperLair',19,19,{ticksToSpawn:36});
  hostile('keeper','Source Keeper','ranged_attack');
  let info=observe();assert.equal(info.npcState.base,'keeper');
  assert.equal(info.outpost.lairs[0].spawnAt,37);
  assert.ok(info.outpost.sites[0].tiles.some(t=>t.lairs.length));
  add('invaderCore',30,29,{level:4});add('tower',30,27,{store:store(230,1000)});
  add('rampart',30,26,{hits:300});add('container',32,28,{store:store(700,2000)});
  hostile('guard','Invader');hostiles[1].body[0].boost='UH';
  h.Game.time++;info=observe();
  const snapshot=h.load('territory.npc').read(info);
  assert.equal(snapshot.base,'keeper');assert.equal(snapshot.phase,'active');
  assert.equal(snapshot.keepers[0].x,15);assert.equal(snapshot.invaders[0].parts.attack,1);
  assert.equal(snapshot.invaders[0].boosts.UH,1);assert.equal(snapshot.roaming,false);
  assert.equal(snapshot.towers[0].energy,230);assert.equal(snapshot.containers[0].used,700);
  assert.equal(snapshot.ramparts[0].hits,300);assert.equal(snapshot.crossings.length,2);
  assert.ok(snapshot.crossings.every(s=>s.entry&&s.retreat));
  assert.equal(info.outpost.kind,'stronghold');
  assert.equal(h.Memory.enclave.keeper,undefined);assert.equal(h.Memory.enclave.campaign,undefined);
});

test('a lesser core deadline and a global reset cannot establish clearance without new vision',()=>{
  const {h,add,observe,structures,name}=world('E42S11',true);
  add('invaderCore',20,23,{level:0,effects:[{effect:1002,ticksRemaining:10}]});
  let info=observe();assert.equal(info.npcState.phase,'lesser');assert.equal(info.npcState.base,'controller');
  h.Game.time=2000;h.reset();info=h.Memory.enclave.intel[name];
  const old=h.load('territory.npc').read(info);
  assert.equal(h.load('reporting.console').territoryReport().rooms.find(r=>r.name===name).npcState.uncertain,true);
  assert.equal(old.phase,'lesser');assert.equal(old.age,1999);assert.equal(old.uncertain,true);
  assert.equal(h.load('territory.intel').safe(info,'test',false),false);
  assert.equal(h.load('territory.intel').probe(info,'test'),true);
  structures.pop();info=observe();
  assert.equal(info.npcState.phase,'clear');assert.equal(info.npcState.base,'controller');
  assert.equal(h.load('territory.intel').safe(info,'test'),true);
});

test('a roaming healer closes cached transit until reobserved and never changes room identity',()=>{
  const {h,home,observe,hostiles,hostile,name}=world('E42S11',true);
  h.Game.map.describeExits=()=>({3:name});
  h.Game.map.findRoute=()=>[{room:name,exit:3}];
  const route=()=>h.load('movement.remote').route(home.room.name,name,h.Memory.enclave,home.room.name,false);
  observe();assert.equal(route().length,1);
  hostile('healer','Invader','heal');h.Game.time++;
  const n=observe().npcState;assert.equal(n.roaming,true);assert.equal(n.base,'controller');
  assert.equal(route(),null);
  h.Game.time+=1800;
  assert.equal(h.load('territory.routes').scoutThrough(h.Memory.enclave.intel[name],'test'),false);
  hostiles.pop();assert.equal(observe().npcState.phase,'clear');assert.equal(route().length,1);
});

test('truncated observations never imply clearance and unchanged ticks do not accumulate snapshots',()=>{
  const {add,observe,h}=world();
  add('invaderCore',15,12,{level:3});
  for(let i=0;i<90;i++)add('rampart',i%45,8+Math.floor(i/45),{hits:123});
  const first=observe().npcState;
  assert.ok(first.truncated);assert.ok(first.ramparts.length<=32);
  for(let i=0;i<25;i++){h.Game.time++;observe();}
  const last=observe().npcState;
  assert.ok(JSON.stringify(last).length<4096);assert.equal(last.phase,'active');
  assert.equal(h.load('territory.npc').read(observe()).uncertain,true);
});
