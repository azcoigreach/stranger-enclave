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

test('a first-spawn guard is posted before contact, holds through scouts and resets, and stands down at completion',()=>{
  const w=claim(),{h,home,remote,site}=w;
  const req=w.update();
  assert.equal(req?.role,'spawnGuard');
  assert.ok(req.body.includes('ranged_attack'));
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
  assert.equal(c.calls.some(a=>a.action==='path'),false);
  c.calls=[];remote.objects[h.constants.FIND_HOSTILE_CREEPS]=[];
  h.Game.time+=30;w.reset();assert.equal(w.update(),null);run();
  assert.equal(c.memory.role,'spawnGuard');assert.equal(c.calls.length,0);
  c.ticksToLive=10;assert.equal(w.update()?.role,'spawnGuard');
  h.Game.spawns[remote.spawn.name]=remote.spawn;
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
  assert.equal(w.update()?.role,'defender');
  remote.controller.my=false;
  h.load('defense.guard').run(c,h.Memory.enclave);
  assert.equal(c.memory.role,'defender');
});
