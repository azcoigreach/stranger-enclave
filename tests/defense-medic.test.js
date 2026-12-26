'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {enemy,defender}=require('./defense-fixture');
const squad=require('./fixtures/defense-medic');
const {position}=require('./harness');

test('an exposed medic must survive concentrated melee and ranged fire for the entire engagement',()=>{
  const w=squad();
  const bruiser=enemy(w,w.home,['attack'],{id:'bruiser',pos:position(24,22,w.name)});
  assert.equal(w.wins([bruiser]),false);
  bruiser.pos=position(25,23,w.name);
  assert.equal(w.wins([bruiser]),true);
  bruiser.body.push({type:'move',hits:100});
  assert.equal(w.wins([bruiser]),false,'a mobile attacker can close the gap');
});

test('a medic behind the line need not cover shots that cannot reach it',()=>{
  const w=squad('ranged_attack',['move', 'move','heal']);
  w.target.body[8].type='ranged_attack';
  w.fighter.body.push(...Array.from({length:20},()=>({type:'move',hits:100})));
  w.fighter.hits=w.fighter.hitsMax=2200;
  // The archer needs more than 12 healing for 100 ticks, so shorten the fight.
  w.target.hits=500;w.target.body.slice(0,5).forEach(part=>part.hits=0);
  w.medic.pos=position(24,20,w.name);
  assert.equal(w.wins(),true);
  w.medic.pos=position(23,21,w.name);
  assert.equal(w.wins(),false);
});

test('concentrated fire uses remaining TOUGH, boosted healing, health and useful life',()=>{
  const w=squad('attack',['tough','move','move','heal']);
  w.fighter.pos=position(22,20,w.name);
  w.medic.pos=position(21,21,w.name);
  assert.equal(w.wins(),false);
  w.medic.body[0].boost='XGHO2';
  assert.equal(w.wins(),true);
  w.medic.body[0].hits=25;w.medic.hits=325;
  assert.equal(w.wins(),false,'one unhealed hit crosses the recovery floor');
  w.medic.body[0].hits=100;w.medic.hits=400;
  delete w.medic.body[0].boost;
  w.medic.body[3].boost='XLHO2';
  assert.equal(w.wins(),true);
  w.medic.ticksToLive=125;
  assert.equal(w.wins(),false);
  w.medic.ticksToLive=130;
  assert.equal(w.wins([],10),false,'the medic must outlive assembly too');
});

test('simultaneous area damage shares one heal action while single-target fire can switch',()=>{
  const w=squad();
  assert.equal(w.wins(),true);
  w.fighter.pos=position(21,20,w.name);
  w.medic.pos=position(21,21,w.name);
  assert.equal(w.wins(),false,'adjacent mass attack deals 10 to each, above 12 shared healing');
  w.medic.body[1].boost='XLHO2';
  assert.equal(w.wins(),true);
});

test('only lasting rampart cover on the medic tile protects an assembled formation',()=>{
  const w=squad(),{home,h,name}=w;
  w.fighter.pos=position(21,20,name);w.medic.pos=position(21,21,name);
  const wall={id:'cover',structureType:'rampart',my:true,hits:5000,pos:w.medic.pos};
  home.objects[h.constants.FIND_STRUCTURES].push(wall);
  assert.equal(w.plan().reason,'COMBINED_COVER');
  h.Game.time++;w.reset();wall.hits=1;
  assert.equal(w.plan().reason,'PROTECT_ASSETS');
  h.Game.time++;wall.hits=5000;wall.pos=position(22,21,name);
  assert.equal(w.plan().reason,'PROTECT_ASSETS');
});

test('a dedicated medic can self-heal and then resume supporting its archer across reset',()=>{
  const w=squad(),{h,medic,fighter}=w;
  assert.equal(w.plan().reason,'COMBINED_COVER');
  for(const patient of [medic,fighter]){
    h.Game.time++;w.reset();
    for(const c of [medic,fighter]){
      c.calls=[];c.hits=c.hitsMax-(c===patient?10:0);c.body[0].hits=c===patient?90:100;
    }
    assert.equal(w.plan().reason,'COMBINED_COVER');
    h.load('defense.roles').run(medic,h.Memory.enclave);
    assert.equal(medic.memory.task,'DEFENSE_SUPPORT');
    assert.deepEqual(medic.calls.filter(a=>a.action==='heal').map(a=>a.target.name),[patient.name]);
  }
});

test('separate attackers can pin a boosted medic while the fighter also needs its healing',()=>{
  const w=squad('ranged_attack',['tough','move','move','heal']);
  w.medic.body[0].boost='XGHO2';
  const bruiser=enemy(w,w.home,['attack'],{id:'bruiser',pos:position(24,22,w.name)});
  // 40 raw concentrated on XGHO2 costs 12 HP. Split fire costs 9 on
  // the medic plus 10 on its unarmored ally, exceeding a single HEAL.
  assert.equal(w.wins([bruiser]),false);
  w.medic.body.at(-1).boost='XLHO2';
  assert.equal(w.wins([bruiser]),true);
});

test('a medic that loses HEAL to the opening volley cannot be credited',()=>{
  const w=squad('attack',['heal',...Array(7).fill('move')]);
  w.fighter.body.push(...Array.from({length:24},()=>({type:'ranged_attack',hits:100})));
  w.fighter.hits=w.fighter.hitsMax=2600;
  // Four volleys would exceed even the linear budget. Limit the fight to
  // two so that only loss of the leading HEAL part rules it out.
  w.target.hits=500;w.target.body.slice(0,5).forEach(part=>part.hits=0);
  w.fighter.pos=position(22,20,w.name);w.medic.pos=position(21,21,w.name);
  w.target.body[5].type='attack';w.target.body[6].type='attack';w.target.body[7].type='attack';
  w.medic.body[0].boost='XLHO2';
  assert.equal(w.wins(),false);
});

test('a disarmed fighter stays in recovery instead of being reassigned as a medic',()=>{
  const w=squad('ranged_attack',['ranged_attack','move','move','move','move','heal']);
  w.medic.body[0].hits=0;w.medic.hits=500;
  w.medic.memory.defenseRoom=w.name;
  assert.equal(w.plan().reason,'PROTECT_ASSETS');
  w.h.load('defense.roles').run(w.medic,w.h.Memory.enclave);
  assert.equal(w.medic.memory.task,'DEFENSE_RECOVER');
});

test('an unsafe spare medic does not rule out a viable archer pair with safe support',()=>{
  const w=squad(),{h,home,name}=w;
  const other=defender(w,['move','ranged_attack'],'second');
  other.pos=position(23,22,name);
  const spare=defender(w,['move','heal'],'injured');
  spare.hits=165;spare.body[0].hits=65;spare.pos=position(22,21,name);
  const healer=enemy(w,home,[...Array(9).fill('move'),'heal'],{id:'support',pos:position(19,20,name)});
  home.objects[h.constants.FIND_HOSTILE_CREEPS]=[w.target,healer];
  const result=w.plan();
  assert.deepEqual([...result.assigned].sort(),['archer','medic','second']);
  assert.equal(result.request,undefined);
});

test('a destroyed back part cannot shift a medic’s armor onto its unprotected front',()=>{
  const w=squad('attack',['move','tough','move','move','heal','tough']);
  w.fighter.pos=position(22,20,w.name);
  w.medic.pos=position(21,21,w.name);
  w.medic.body[1].boost='XGHO2';
  w.medic.body[5].hits=0;
  w.medic.hits=500;
  // 30 melee hits the front MOVE. 470 HP would breach the 480 floor.
  assert.equal(w.wins(),false);
  w.medic.pos=position(23,21,w.name);
  assert.equal(w.wins(),true,'out of reach but adjacent to its archer');
});
