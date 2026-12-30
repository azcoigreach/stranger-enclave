'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness,position,store}=require('./harness');

function lane(){
  const h=harness(),{room,objects}=h.addRoom('E23S47',{level:6});
  h.Game.time=200;
  const at=(x,y)=>position(x,y,room.name),dest='E24S47';
  room.storage={id:'bank',my:true,isActive:()=>true,structureType:'storage',pos:at(39,13),store:store(110772,1000000)};
  objects[h.constants.FIND_STRUCTURES].push(room.storage);
  const out=h.addWorker(room,'out'),idle=h.addWorker(room,'industry');
  out.pos=at(39,14);idle.pos=at(40,15);
  Object.assign(out.memory,{role:'remoteHauler',task:'REMOTE_TRAVEL'});
  Object.assign(idle.memory,{role:'industryHauler',task:'WITHDRAW_energy',
    moveGoal:{roomName:room.name,x:39,y:13,range:1,tick:40}});
  objects[h.constants.FIND_CREEPS]=[out,idle];
  const parking=at(39,16),onward=at(41,16),open=[out.pos,idle.pos,parking,onward,at(40,14)];
  room.getTerrain=()=>({get:(x,y)=>open.some(p=>p.x===x&&p.y===y)?0:1});
  const m={block:h.load('territory.policy').blockFor(room.name),colonies:{},intel:{}};
  const dispatch=(industry={},evacuated=new Set())=>h.load('industry.local').haul(
    h.load('colony.snapshot').create(room),{industry},m,evacuated);
  const leave=(partial=false)=>{
    h.load('territory.routes').find=()=>[{room:dest,exit:3}];
    h.context.PathFinder.search=(_o,_g,opts)=>({
      incomplete:partial||opts.roomCallback(room.name).get(40,15)===255,
      cost:10,path:[idle.pos,onward,position(1,22,dest)]});
    return h.load('movement.remote').travel(out,dest,m);
  };
  return {h,out,idle,parking,objects,room,dispatch,leave,y:h.load('movement.yield')};
}

test('an idle industry hauler clears a complete outbound route without occupying storage or the following step',()=>{
  const {h,out,idle,dispatch,leave,parking,y}=lane();
  dispatch();
  assert.equal(leave(),h.constants.OK);
  assert.deepEqual(out.calls,[{action:'step',direction:4}]);
  assert.deepEqual(idle.calls,[{action:'step',direction:6}]);
  assert.ok(y.held(idle)&&y.held(out));
  assert.ok(y.denied(out,parking)&&y.denied(idle,idle.pos));
  assert.ok(!y.denied(out,idle.pos)&&!y.denied(idle,parking));
});

test('only the current industry dispatch can establish idleness, including after a reset',()=>{
  const {h,idle,dispatch,leave}=lane();
  dispatch();h.Game.time++;
  assert.equal(leave(),h.constants.ERR_BUSY);
  h.Game.time++;dispatch();h.reset();
  assert.equal(leave(),h.constants.ERR_BUSY);
  assert.equal(idle.calls.length,0);
  h.Game.time++;dispatch();
  assert.equal(leave(),h.constants.OK);
});

test('industry traffic respects the dispatch, safety, route and parking constraints',()=>{
  for(const [name,setup] of Object.entries({
    assigned:w=>w.dispatch({haul:{from:'missing',to:'bank',amount:10,resource:'energy'}}),
    working:w=>{w.idle.memory.moveGoal.tick=w.h.Game.time-1;w.dispatch({haul:{from:'missing'}});},
    moving:w=>{w.dispatch();w.idle.memory.moveGoal.tick=w.h.Game.time;},
    reassigned:w=>{w.dispatch();w.idle.memory.industryJob={to:'bank'};},
    market:w=>w.dispatch({marketAction:w.h.Game.time}),
    loaded:w=>{w.idle.store.energy=20;w.dispatch();},
    emergency:w=>w.dispatch({},new Set([w.idle.name])),
    hostiles:w=>{w.objects[w.h.constants.FIND_HOSTILE_CREEPS]=[{}];w.dispatch();},
    tired:w=>{w.idle.fatigue=1;w.dispatch();},
    broken:w=>{w.idle.body.pop();w.dispatch();},
    held:w=>{w.dispatch();w.y.hold(w.idle);},
    evacuating:w=>{w.dispatch();w.out.memory.evacuation={};},
    returning:w=>{w.out.memory.task='REMOTE_RETURN';w.dispatch();},
    carrying:w=>{w.out.store.energy=30;w.dispatch();},
    protected:w=>{w.dispatch();w.y.reserve(w.idle.pos,w.out);},
    noParking:w=>{w.dispatch();w.y.reserve(w.parking,w.out);},
    site:w=>{w.objects[w.h.constants.FIND_MY_CONSTRUCTION_SITES]=[{pos:w.parking,structureType:'extension'}];w.dispatch();},
    occupied:w=>{w.h.addWorker(w.room,'third').pos=w.parking;w.dispatch();},
    station:w=>{w.room.controller.pos=w.parking;w.dispatch();},
    partial:w=>w.dispatch()
  })){
    const w=lane();setup(w);
    assert.notEqual(w.leave(name==='partial'),w.h.constants.OK,name);
    assert.equal(w.idle.calls.some(c=>c.action==='step'),false,name);
    assert.equal(w.out.calls.length,0,name);
  }
});

test('a rejected step never reserves a destination or reports a successful yield on retry',()=>{
  for(const first of [true,false]){
    const {h,out,idle,dispatch,leave,parking,y}=lane();
    const canceled=[];
    idle.cancelOrder=action=>canceled.push(action);
    (first?idle:out).move=()=>h.constants.ERR_TIRED;
    dispatch();
    assert.equal(leave(),h.constants.ERR_BUSY);
    assert.equal(leave(),h.constants.ERR_BUSY);
    assert.deepEqual(canceled,first?[]:['move']);
    assert.equal(out.calls.length,0);
    assert.ok(!y.denied(out,parking)&&!y.denied(idle,idle.pos));
  }
});
