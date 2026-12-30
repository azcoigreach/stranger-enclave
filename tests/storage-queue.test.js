'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness,position,store}=require('./harness');

function queue(){
  const h=harness(),{room,objects}=h.addRoom('E23S47',{level:6});
  const at=(x,y)=>position(x,y,room.name),dest='E24S47';
  room.storage={id:'bank',my:true,structureType:'storage',pos:at(39,13),store:store(110772,1000000)};
  objects[h.constants.FIND_STRUCTURES].push(room.storage);
  const add=(name,x,y,role,task,energy=0)=>{
    const c=h.addWorker(room,name,energy);c.pos=at(x,y);
    Object.assign(c.memory,{role,task});return c;
  };
  const out=add('out',40,13,'remoteHauler','REMOTE_TRAVEL');
  const next=add('leader',39,14,'remoteHauler','REMOTE_TRAVEL');
  const arrival=add('arrival',41,14,'distributor','DISTRIBUTE_WITHDRAW');
  const memory={block:h.load('territory.policy').blockFor(room.name),colonies:{},intel:{}};
  function start(){
    h.load('territory.routes').find=()=>[{room:dest,exit:3}];
    next.memory.moveGoal={roomName:dest,x:25,y:25,tick:h.Game.time,range:23};
    h.context.PathFinder.search=()=>({incomplete:false,cost:10,path:[next.pos,position(1,22,dest)]});
    arrival.moveTo=()=>-2;
  }
  start();
  const leave=()=>h.load('movement.remote').travel(out,dest,memory);
  const enter=()=>h.load('movement.local').move(arrival,room.storage.pos,1,memory.block);
  return {h,room,objects,arrival,out,next,start,enter,leave,at};
}

for(const reverse of [false,true])for(const role of ['distributor','remoteHauler','hauler']){
  test('storage queue exchanges blocked '+role+' and empty outbound, reverse='+reverse,()=>{
    const {h,arrival,out,enter,leave,start}=queue();
    if(role!=='distributor'){
      arrival.memory.role=role;arrival.store.energy=50;
      arrival.memory.task=role==='hauler'?'HAUL_STORAGE_DEPOSIT':'REMOTE_RETURN';
    }
    // A blocked departure alone cannot evict anybody.
    assert.equal(leave(),-4);assert.equal(arrival.calls.length,0);
    h.Game.time++;h.reset();start();
    for(const run of reverse?[leave,enter]:[enter,leave])run();
    assert.deepEqual(out.calls,[{action:'step',direction:4}]);
    assert.deepEqual(arrival.calls,[{action:'step',direction:8}]);
    const y=h.load('movement.yield');
    assert.ok(y.held(out)&&y.held(arrival));
    assert.ok(y.denied({room:out.room},out.pos)&&y.denied({room:out.room},arrival.pos));
    leave();enter();assert.equal(out.calls.length+arrival.calls.length,2);
    h.Game.time++;assert.ok(!y.held(out)&&!y.held(arrival));
  });
}

test('storage exchanges protect both endpoints and require two live trips in the same tick',()=>{
  for(const block of ['held','claim','fatigue','immobile','site','station','evacuating','spawning',
    'attack','unsafe','loaded','idle','differentTick','clear','otherTarget','inactive','reassigned']){
    const {h,room,objects,arrival,out,at,enter,leave}=queue();
    const y=h.load('movement.yield');
    if(block==='held')y.hold(arrival);
    if(block==='claim')y.reserve(out.pos,arrival);
    if(block==='fatigue')arrival.fatigue=1;
    if(block==='immobile')out.body=[];
    if(block==='site')objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[{pos:arrival.pos,structureType:'extension'}];
    if(block==='station'){
      room.controller.pos=at(42,15);
      h.load('economy.stations').layout=()=>({positions:[out.pos]});
    }
    if(block==='evacuating')arrival.memory.evacuation={};
    if(block==='spawning')arrival.spawning=true;
    if(block==='attack')objects[h.constants.FIND_HOSTILE_CREEPS]=[{}];
    if(block==='unsafe')h.load('territory.routes').find=()=>null;
    if(block==='loaded')out.store.energy=50;
    if(block==='idle')arrival.memory.task='DISTRIBUTOR_WAIT_DEMAND';
    if(block==='clear')h.context.PathFinder.search=()=>({incomplete:false,path:[at(41,12)]});
    if(block==='inactive')room.storage.isActive=()=>false;
    if(block==='otherTarget')h.load('movement.local').move(arrival,at(43,14),1,h.load('territory.policy').blockFor(room.name));
    else enter();
    if(block==='differentTick')h.Game.time++;
    if(block==='reassigned')y.hold(arrival);
    leave();
    assert.ok(!arrival.calls.some(a=>a.action==='step')&&!out.calls.some(a=>a.action==='step'),block);
  }
});

test('a late departure clears only the matching failed approach and cannot swap twice',()=>{
  const {h,room,arrival,out,enter,leave,at}=queue();
  const extra=h.addWorker(room,'other',50);extra.pos=at(41,12);
  Object.assign(extra.memory,{role:'hauler',task:'HAUL_STORAGE_DEPOSIT'});
  enter();arrival.memory.inaccessible={id:room.storage.id,tick:h.Game.time};
  leave();
  assert.equal(arrival.memory.inaccessible,undefined);
  h.load('movement.local').move(extra,room.storage.pos,1,h.load('territory.policy').blockFor(room.name));
  assert.equal(out.calls.length,1);
  assert.ok(!extra.calls.some(a=>a.action==='step'));
});

test('a successful approach is never overwritten by a later exchange',()=>{
  const {arrival,out,enter,leave}=queue();
  let native=0;
  arrival.moveTo=()=>{native++;return 0;};
  assert.equal(enter(),0);
  assert.equal(native,1);
  assert.equal(leave(),-4);
  assert.equal(arrival.calls.length+out.calls.length,0);
});

test('a waiting departure is matched before issuing native movement',()=>{
  const {arrival,enter,leave}=queue();
  arrival.moveTo=()=>assert.fail('already matched a departure');
  assert.equal(leave(),-4);
  assert.equal(enter(),0);
  assert.deepEqual(arrival.calls,[{action:'step',direction:8}]);
});

for(const first of ['arrival','departure'])for(const reject of ['arrival','departure']){
  test('a rejected '+reject+' move leaves the storage trip uncommitted, first='+first,()=>{
    const {h,room,out,arrival,enter,leave}=queue();
    Object.assign(arrival.memory,{role:'remoteHauler',task:'REMOTE_RETURN'});
    arrival.store.energy=50;
    const moves=[],tracked=[];
    arrival.move=()=>{moves.push('arrival');return reject==='arrival'?-4:0;};
    out.move=()=>{moves.push('departure');return reject==='departure'?-4:0;};
    arrival.cancelOrder=name=>{moves.push('cancel '+name);return 0;};
    const work={assignments:{track:(...args)=>tracked.push(args),end:()=>{}}};
    const receive=()=>h.load('economy.cargo').commit(work,arrival,'DELIVER',room.storage,50,-9,enter);
    if(first==='departure')assert.equal(leave(),-4);
    assert.equal(receive(),false);
    if(first==='arrival'){
      assert.equal(arrival.memory.inaccessible?.id,room.storage.id);
      assert.equal(leave(),-4);
      assert.equal(arrival.memory.inaccessible?.id,room.storage.id);
    }
    assert.ok(tracked.every(row=>row[3]===0));
    assert.deepEqual(moves,reject==='arrival'?['arrival']:['arrival','departure','cancel move']);
    assert.ok(!h.load('movement.yield').denied(out,out.pos));
    assert.notEqual(arrival.memory.moveReason,'YIELD_TRAFFIC');
    assert.notEqual(out.memory.moveReason,'YIELD_TRAFFIC');
  });
}

test('a full storage approach defers withdrawal without a native move or pickup reservation',()=>{
  const {h,room,arrival,out,enter,leave}=queue();
  room.getTerrain=()=>({get:(x,y)=>x===out.pos.x&&y===out.pos.y?0:1});
  arrival.moveTo=()=>assert.fail('must not issue a partial move');
  const tracked=[],work={assignments:{track:(...args)=>tracked.push(args)}};
  const collect=()=>h.load('economy.cargo').commit(work,arrival,'COLLECT',room.storage,50,-9,enter);
  assert.equal(collect(),false);
  assert.equal(tracked[0][3],0);
  assert.equal(leave(),0);
  assert.equal(arrival.calls.length,1);
  assert.equal(out.calls.length,1);
});

test('a failed withdrawal swap cannot succeed on redispatch or affect a later pickup',()=>{
  const {h,room,arrival,enter,leave}=queue();
  const work={assignments:{track:()=>{}}};
  const cargo=h.load('economy.cargo');
  const collect=()=>cargo.commit(work,arrival,'COLLECT',room.storage,50,-9,enter);
  assert.equal(leave(),-4);
  arrival.move=()=>-4;
  assert.equal(collect(),false);
  assert.equal(collect(),false);
  h.Game.time++;
  assert.equal(cargo.commit(work,arrival,'COLLECT',room.storage,50,-9,()=>-11),true);
});

test('a busy approach awaiting a later departure does not reserve a pickup',()=>{
  const {h,room,arrival,enter,leave}=queue();
  arrival.moveTo=()=>-4;
  const tracked=[],work={assignments:{track:(...row)=>tracked.push(row)}};
  const result=h.load('economy.cargo').commit(work,arrival,'COLLECT',room.storage,50,-9,enter);
  assert.equal(result,false);
  assert.equal(tracked[0][3],0);
  assert.equal(leave(),0);
  assert.equal(arrival.memory.lastMove,0);
});
