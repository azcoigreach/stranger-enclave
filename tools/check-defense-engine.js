'use strict';
/** Optional, isolated real-engine intent checks. All world objects and bulk writes
 * live in this process. Never connects to the user's server or loads its config.
 * node tools/check-defense-engine.js /path/to/node_modules/@screeps/engine
 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engine=path.resolve(process.argv[2]||'');
if(!fs.existsSync(path.join(engine,'src/processor/intents/creeps/attack.js')))throw new Error('Supply an installed @screeps/engine package directory');
process.env.ENCLAVE_ENGINE_ROOT=engine;
process.env.DRIVER_MODULE=require.resolve('./defense-engine-driver.cjs');
const C=require('./defense-engine-driver.cjs').constants;
const intent=name=>require(path.join(engine,'src/processor/intents',name));
const movement=intent('movement');
const {world,enemy}=require('../tests/defense-fixture');
const {position}=require('../tests/harness');
const results=[];
function scope(objects){
  let id=0;const roomObjects=Object.fromEntries(objects.map(o=>[o._id,o]));
  const s={roomObjects,roomTerrain:'0'.repeat(2500),gameTime:1,eventLog:[],roomInfo:{},
    bulk:{update(o,data){if(typeof o==='string')o=roomObjects[o];for(const [k,v] of Object.entries(data))o[k]=v&&typeof v==='object'&&!Array.isArray(v)?{...o[k],...v}:v;},remove(k){delete roomObjects[k];},insert(o){o._id=`created-${id++}`;roomObjects[o._id]=o;}}};
  return s;
}
function creep(id,body,user,x=20,y=20){return {_id:id,name:id,type:'creep',room:'W4N1',user,x,y,
  body:body.map(type=>({type,hits:100})),hits:body.length*100,hitsMax:body.length*100,store:{},storeCapacity:0,
  fatigue:0,ageTime:1501,_ticksToLive:1500,actionLog:{}};}
function begin(s){
  // Real processors receive new database objects each tick; transient effectiveness
  // fields must not survive our in-memory object reuse.
  for(const c of Object.values(s.roomObjects)){if(c.body)for(const p of c.body)delete p._oldHits;delete c._oldFatigue;}
  movement.init(s.roomObjects,s.roomTerrain);
}
function resolve(s){
  movement.check();for(const c of Object.values(s.roomObjects))if(c.type==='creep')intent('creeps/tick')(c,s);
  s.gameTime++;
}
// Feed the bot's accepted tower volley into the stock processors. Mobile
// attacks and healing are scripted to isolate damage, rounding and part loss.
const {cases,parts,encounter}=require('../tests/fixtures/defense-volleys');
for(const spec of cases){
  const {h,target,volley}=encounter(spec);
  const foe=creep('foe',spec.body,'enemy');
  foe.body=parts(spec);
  foe.hits=target.hits;
  const towers=spec.ranges.map((d,i)=>({_id:'tower'+i,type:'tower',user:'friendly',
    x:20+d,y:20+i,store:{energy:1000},actionLog:{}}));
  const fighter=creep('fighter',Array(spec.mobile||1).fill('ranged_attack'),'friendly',20,22);
  const support=creep('support',Array(spec.heals||1).fill('heal'),'enemy',20,19);
  const s=scope([foe,...towers,fighter,support]),trace=[];
  for(const [tick,expected] of spec.trace.entries()){
    begin(s);
    target.body=foe.body;target.hits=foe.hits;
    h.Game.time=s.gameTime;
    const {p,focus,fired}=volley();
    const eta=Math.max(0,(spec.eta||0)-tick);
    const model=h.load('defense.focus');
    assert.equal(model.finish(focus,p,eta,(spec.mobile||0)*C.RANGED_ATTACK_POWER),spec.trace.length-tick,spec.name);
    assert.equal(fired.length,expected===0?spec.shots??towers.length:towers.length,spec.name);
    for(const shot of fired)intent('towers/attack')(s.roomObjects[shot.id],{id:'foe'},s);
    if(spec.mobile&&!eta)intent('creeps/rangedAttack')(fighter,{id:'foe'},s);
    if(spec.heals)intent('creeps/heal')(support,{id:'foe'},s);
    if(spec.body.includes('heal'))intent('creeps/heal')(foe,{id:'foe'},s);
    const raw=foe._damageToApply||0;
    const forecast=model.afterVolley(p,p.hits,raw,focus.heal);
    resolve(s);
    const hits=s.roomObjects.foe?.hits||0;
    assert.equal(hits,expected,spec.name);
    assert.equal(hits,Math.max(0,forecast),spec.name);
    trace.push(hits);
  }
  assert.equal(s.roomObjects.foe,undefined,spec.name);
  results.push({scenario:spec.name,trace,energySpent:towers.reduce((n,t)=>n+1000-t.store.energy,0)});
}
// Isolate the native creep tick after intents have accumulated. Check both
// boost positions, partial HP, damage boundaries and same-tick healing.
{
  const {h}=world();
  const model=h.load('defense.focus'),threat=h.load('defense.threat');
  let total=0;
  for(const a of [undefined,'GO','GHO2','XGHO2'])for(const b of [undefined,'GO','GHO2','XGHO2']){
    for(const hp of [0,1,12,33,50,89,90,91,99,100])for(const raw of [10,50,100,150,180,210,240,300,450,600,750,900])for(const heal of [0,12,48]){
      const c=creep('foe',['tough','tough','attack'],'enemy');
      Object.assign(c.body[0],{hits:hp,boost:a});c.body[1].boost=b;
      c.hits=hp+200;
      const p=threat.profile({...c,pos:{x:20,y:20}});
      const expected=Math.max(0,model.afterVolley(p,c.hits,raw,heal));
      const s=scope([c]);begin(s);
      c._damageToApply=raw;c._healToApply=heal;resolve(s);
      assert.equal(s.roomObjects.foe?.hits||0,expected,JSON.stringify([a,b,hp,raw,heal]));
      total++;
    }
  }
  results.push({scenario:'two TOUGH parts and an unboosted tail',comparisons:total});
}
// Fixed positions under continuous area fire. A rejected formation gets no
// combat orders. Accepted pairs must hold for the entire 100-tick fight.
const squad=require('../tests/fixtures/defense-medic');
for(const mode of ['exposed','rampart','boosted heal']){
  const w=squad(),{fighter,medic,h,home,name,target}=w;
  fighter.pos=position(21,20,name);medic.pos=position(21,21,name);
  const archer=creep('archer',['move','ranged_attack'],'friendly',21,20);
  const support=creep('medic',['move','heal'],'friendly',21,21);
  const foe=creep('enemy',target.body.map(p=>p.type),'enemy');
  const wall={_id:'wall',type:'rampart',user:'friendly',hits:5000,x:21,y:21};
  const s=scope([archer,support,foe,...(mode==='rampart'?[wall]:[])]);
  if(mode==='boosted heal')support.body[1].boost='XLHO2';
  if(mode==='rampart')home.objects[h.constants.FIND_STRUCTURES].push({
    id:wall._id,structureType:wall.type,my:true,hits:wall.hits,pos:medic.pos});
  let self=0,ally=0,released;
  while(s.roomObjects.enemy&&s.gameTime<=100){
    begin(s);
    h.Game.time=s.gameTime;
    if(s.gameTime===31)w.reset();
    for(const [actor,raw] of [[fighter,archer],[medic,support],[target,foe]]){
      actor.body=raw.body;actor.hits=raw.hits;actor.calls=[];
    }
    if(mode==='rampart')home.objects[h.constants.FIND_STRUCTURES].find(t=>t.id==='wall').hits=wall.hits;
    const plan=w.plan();
    intent('creeps/rangedMassAttack')(foe,{},s);
    if(mode==='exposed'){
      assert.equal(plan.reason,'PROTECT_ASSETS');
      resolve(s);
      assert.equal(archer.hits,190);assert.equal(support.hits,190);
      break;
    }
    assert.equal(plan.reason,'COMBINED_COVER',mode+' tick '+s.gameTime);
    for(const actor of [fighter,medic])h.load('defense.roles').run(actor,h.Memory.enclave);
    const heals=medic.calls.filter(c=>c.action==='heal');
    assert.ok(heals.length<=1);
    if(plan.assigned.includes(medic.name)){
      assert.equal(heals.length,1);
    }else{
      // The archer can close alone once the remaining hits fit its margin.
      released??=s.gameTime;
      assert.ok(foe.hits<=40&&heals.every(c=>c.target===medic));
    }
    if(heals.length){
      if(heals[0].target===medic)self++;else ally++;
      intent('creeps/heal')(support,{id:heals[0].target.id},s);
    }
    assert.ok(fighter.calls.some(c=>c.action==='rangedAttack'&&c.target===target));
    intent('creeps/rangedAttack')(archer,{id:'enemy'},s);
    resolve(s);
    assert.ok(archer.hits>=160&&support.hits>=160);
  }
  if(mode!=='exposed'){
    assert.equal(s.roomObjects.enemy,undefined);
    assert.ok(released>=97&&released<=100);
    assert.ok(ally>0);
    if(mode==='boosted heal')assert.ok(self>0);
    else assert.equal(self,0);
  }
  results.push({scenario:'medic under mass fire',mode,accepted:mode!=='exposed',self,ally,released,
    archerHits:archer.hits,medicHits:support.hits});
}
// Tower decision uses the bot's actual observation/dispatcher; damage/energy are
// resolved by the installed engine, including falloff and creep body attrition.
{
  const w=world();enemy(w,w.home,undefined,{pos:position(45,45,w.home.room.name)});w.home.objects[1].push({id:'tower',my:true,isActive:()=>true,structureType:'tower',pos:position(25,25,w.home.room.name),store:{getUsedCapacity:()=>1000}});
  w.update();assert.equal(w.h.Memory.enclave.defense.rooms[w.home.room.name].mode,'tower');
  const foe=creep('foe',['attack','move'],'2',45,45),tower={_id:'tower',type:'tower',user:'friendly',x:25,y:25,store:{energy:1000},actionLog:{}};
  const s=scope([foe,tower]);let ticks=0;
  while(s.roomObjects.foe&&ticks<10){begin(s);intent('towers/attack')(tower,{id:'foe'},s);resolve(s);ticks++;}
  assert.equal(s.roomObjects.foe,undefined);assert.equal(tower.store.energy,980);
  results.push({scenario:'tower-solvable invader',decision:'tower',resolvedTicks:ticks,energySpent:1000-tower.store.energy,hostileDestroyed:true});
}
// Exercise the bot's affordable counters against actual simultaneous hostile
// fire/healing. Conservative worst case: adjacent, no ramparts, no kiting credit.
for(const [label,foeBody] of [['unarmed raider',['work','carry','move']],['melee invader',['attack','move']],['healing player',['ranged_attack','heal','move','move']]]){
  const w=world();enemy(w,w.remote,foeBody,{owner:{username:label==='healing player'?'player':'Invader'}});w.observe();
  if(label==='unarmed raider'){
    w.update();
    assert.equal(w.h.Memory.enclave.defense.rooms[w.remote.room.name],undefined);
    results.push({scenario:label,defenderRequested:false});continue;
  }
  const profiles=w.h.Memory.enclave.intel[w.remote.room.name].hostiles;
  const body=w.h.load('defense.threat').bodyFor(1800,profiles,10);assert.ok(body,`${label}: affordable counter`);
  const guard=creep('guard',body,'friendly',21,20),foe=creep('foe',foeBody,'enemy');
  const s=scope([guard,foe]);let ticks=0;
  while(s.roomObjects.foe&&s.roomObjects.guard&&ticks<200){
    begin(s);
    // The actual role chooses intents using resolved damage/body state each tick.
    const actor=w.h.addWorker(w.remote.room,'guard');actor.body=guard.body;actor.hits=guard.hits;actor.hitsMax=guard.hitsMax;
    actor.pos=position(guard.x,guard.y,w.remote.room.name);actor.memory={role:'defender',home:w.home.room.name,defenseRoom:w.remote.room.name};
    actor.ticksToLive=1500-ticks;
    const hostile=w.remote.objects[4][0];hostile.body=foe.body;hostile.hits=foe.hits;
    w.h.Game.time=ticks+1;w.update();w.h.load('defense.roles').run(actor,w.h.Memory.enclave);
    for(const call of actor.calls){if(['attack','rangedAttack','heal'].includes(call.action))intent(`creeps/${call.action}`)(guard,{id:call.action==='heal'?'guard':'foe'},s);}
    if(foeBody.includes('attack'))intent('creeps/attack')(foe,{id:'guard'},s);
    if(foeBody.includes('ranged_attack'))intent('creeps/rangedAttack')(foe,{id:'guard'},s);
    if(foeBody.includes('heal'))intent('creeps/heal')(foe,{id:'foe'},s);
    resolve(s);ticks++;
  }
  assert.ok(s.roomObjects.guard,`${label}: defender survived`);assert.equal(s.roomObjects.foe,undefined,`${label}: threat removed`);
  results.push({scenario:label,body:[...body],resolvedTicks:ticks,defenderHits:guard.hits,hostileDestroyed:true});
}
// Resolve one actual evacuation border crossing. The fixture supplies a complete
// one-step escape path; pathfinding and whole-world travel are not simulated here.
{
  const w=world();enemy(w,w.remote);const c=w.h.addWorker(w.remote.room,'miner');c.pos=position(1,25,w.remote.room.name);
  Object.assign(c.memory,{home:w.home.room.name,role:'remoteMiner',targetRoom:w.remote.room.name});w.update();
  w.h.context.PathFinder.search=()=>({incomplete:false,path:[position(0,25,w.remote.room.name)],cost:2});
  w.h.load('defense.civilian').run(c,w.h.Memory.enclave);assert.equal(c.memory.evacuation.fallback,w.home.room.name);
  assert.equal(c.calls[0].action,'path');
  const raw=creep('miner',['work','move'],'friendly',1,25),s=scope([raw]);begin(s);
  intent('creeps/move')(raw,{direction:7},s);resolve(s);
  assert.deepEqual(raw.interRoom,{room:w.home.room.name,x:49,y:25});
  results.push({scenario:'unguarded remote withdrawal',fallback:c.memory.evacuation.fallback,resolvedExit:raw.interRoom,civilianWorkIntents:0});
}
// A MOVE-only scout advances toward an occupied colony's first spawn site.
// Compare the same approach with and without the standing guard.
for(const protectedSite of [false,true]){
  const w=world(),{h,home,remote}=w,room=remote.room.name;
  remote.controller.my=true;remote.controller.owner=home.controller.owner;
  const site={_id:'site',type:'constructionSite',user:'friendly',structureType:'spawn',
    name:'First',room,x:20,y:20,progress:14960,progressTotal:15000};
  remote.objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[{structureType:'spawn',pos:position(20,20,room)}];
  h.Memory.enclave.claimMission={home:home.room.name,target:room,phase:'support'};
  w.observe();
  const colonies=[home,remote].map(r=>h.load('colony.snapshot').create(r.room));
  h.load('defense.dispatch').update(colonies,h.Memory.enclave);
  const request=h.load('defense.dispatch').request(colonies[0],h.Memory.enclave);
  assert.equal(request.role,'spawnGuard');
  const guard=creep('guard',request.body,'friendly',20,19),scout=creep('scout',['move'],'visitor',24,20);
  const pioneer=creep('builder',['work','carry','move'],'friendly',19,20);
  pioneer.store.energy=50;
  const actor=h.addWorker(remote.room,'guard');
  // Use the actual posted guard's active parts for the bot's attack check.
  // addWorker defaults to a generalist with no ranged weapon.
  Object.assign(actor,{body:guard.body,hits:guard.hits,hitsMax:guard.hitsMax});
  Object.assign(actor.memory,{role:request.role,targetRoom:room});
  actor.pos=position(guard.x,guard.y,room);
  const observed=enemy(w,remote,['move'],{owner:{username:'visitor'}});
  const s=scope([site,pioneer,scout,...(protectedSite?[guard]:[])]);
  s.stats={inc(){}};
  s.roomController={user:'friendly',level:1};
  for(let tick=0;tick<10&&s.roomObjects.site;tick++){
    begin(s);
    if(s.roomObjects.scout){
      observed.pos=position(scout.x,scout.y,room);actor.calls=[];
      if(protectedSite){
        h.load('defense.guard').run(actor,h.Memory.enclave);
        if(actor.calls.some(c=>c.action==='rangedAttack'&&c.target===observed))
          intent('creeps/rangedAttack')(guard,{id:'scout'},s);
      }
      if(scout.x>site.x)intent('creeps/move')(scout,{direction:7},s);
    }
    intent('creeps/build')(pioneer,{id:'site'},s);
    resolve(s);
  }
  assert.equal(Object.values(s.roomObjects).some(o=>o.type==='spawn'),protectedSite);
  assert.equal(Boolean(s.roomObjects.scout),!protectedSite);
  assert.equal(s.roomObjects.site,undefined);
  results.push({scenario:'scout approaches first spawn',guard:protectedSite,spawnCompleted:protectedSite,ticks:s.gameTime-1});
}
console.log(JSON.stringify({engine:require(path.join(engine,'package.json')).version,node:process.version,
  isolation:'in-memory engine processors; no server connection, database, world reset, or activation',
  limits:'Supplied paths and hostiles, fixed positions during combat; not a live-server raid, full-world simulation, or CPU benchmark.',results},null,2));
