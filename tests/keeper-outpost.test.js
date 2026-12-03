'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {world,defender}=require('./defense-fixture');
const {position}=require('./harness');

test('travel, overlapping lairs, recovery and expected guard lifetime bound each trip',()=>{
  const w=world(),{h,remote}=w;
  const guard=defender(w,[...Array(20).fill('attack'),...Array(4).fill('heal')],'guard',remote);
  guard.memory.role='keeperGuard';guard.pos=position(21,19,remote.room.name);
  const site={x:20,y:20},path=[position(12,18,remote.room.name)];
  const op={members:{guard:{}},room:remote.room.name};
  const info={lastSeen:h.Game.time,outpost:{kind:'keeper',lairs:[{x:20,y:21,spawnAt:h.Game.time+100},{x:12,y:18,spawnAt:h.Game.time+32}]}};
  const check=(duration)=>h.load('operations.keeper').coverage(op,site,info,path,duration);
  assert.equal(check(20),'COVERED');assert.equal(check(32),'WINDOW_CLOSING');
  delete info.outpost.lairs[1].spawnAt;assert.equal(check(5),'AWAIT_LAIR_TIMER');
  info.outpost.lairs[1].spawnAt=h.Game.time+100;
  guard.hits--;assert.equal(check(5),'GUARD_GAP');guard.hits++;
  guard.ticksToLive=24;assert.equal(check(10),'GUARD_GAP');guard.ticksToLive=100;
  info.lastSeen--;assert.equal(check(10),'STALE_VISION');info.lastSeen++;
  info.hostiles=[{kind:'keeper',x:12,y:18}];assert.equal(check(5),'KEEPER_ACTIVE');info.hostiles=[];
  info.outpost.kind='stronghold';assert.equal(check(10),'ROUTE_THREAT');
  info.outpost.kind='keeper';delete h.Game.creeps.guard;assert.equal(check(5),'GUARD_GAP');
});

test('mineral eligibility needs an active extractor, mineral demand and a reachable route',()=>{
  const {h,home,remote,observe,reset}=world();
  delete remote.room.controller;
  const c=h.constants,near=position(22,21,remote.room.name);
  remote.objects[c.FIND_STRUCTURES]=[{id:'lair',structureType:'keeperLair',pos:near,ticksToSpawn:110}];
  remote.objects[c.FIND_MINERALS]=[{id:'ore',mineralType:'H',mineralAmount:400,pos:near}];
  const record=h.Memory.enclave.colonies[home.room.name];
  home.room.energyCapacityAvailable=4000;record.budget={stored:90000,reserveFloor:10000};
  h.Memory.enclave.mineralNeeds=['H'];observe();
  assert.equal(h.Memory.enclave.intel[remote.room.name].outpost.sites.find(s=>s.id==='ore').available,false);
  remote.objects[c.FIND_STRUCTURES].push({structureType:'extractor',pos:near,isActive:()=>true});observe();
  h.load('operations.keeper').update(h.Memory.enclave);
  assert.equal(h.Memory.enclave.keeper.resource,'H');
  assert.deepEqual(Array.from(h.Memory.enclave.intel[remote.room.name].outpost.sites.find(s=>s.id==='ore').tiles[0].lairs),['lair']);
  const id=h.Memory.enclave.keeper.site;reset();h.Game.time++;observe();
  h.context.PathFinder.search=()=>({incomplete:true,path:[],cost:0});
  h.load('operations.keeper').update(h.Memory.enclave);assert.equal(h.Memory.enclave.keeper.site,id);
  assert.equal(h.Memory.enclave.keeper.reason,'BLOCKED_ROUTE');
});
