'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness,position}=require('./harness');
const a='E43S15',b='E44S15',d='E45S15';
function world(){
  const h=harness(),home=h.addRoom(a,{level:5}),mid=h.addRoom(b),end=h.addRoom(d);
  for(const r of [mid,end]){
    delete h.Game.spawns[r.spawn.name];delete r.room.controller;r.objects[h.constants.FIND_STRUCTURES]=[];
  }
  h.Game.map.describeExits=n=>n===a?{3:b}:n===b?{7:a,3:d}:{7:b};
  h.Game.map.findRoute=(from,to,{routeCallback})=>{
    const path=from===a&&to===d?[b,d]:[to];
    return path.some((n,i)=>routeCallback(n,path[i-1]||from)===Infinity)?-2:path.map(room=>({room,exit:to===a?7:3}));
  };
  const state=()=>h.Memory.enclave;
  h.load('core.memory').initialize();
  h.Game.time=200;
  const lair={id:'lair',structureType:'keeperLair',pos:position(16,22,b),ticksToSpawn:60};
  mid.objects[h.constants.FIND_STRUCTURES].push(lair);
  const keeper={id:'sk',owner:{username:'Source Keeper'},pos:position(34,34,b),body:[{type:'ranged_attack',hits:100},{type:'move',hits:100}]};
  mid.objects[h.constants.FIND_HOSTILE_CREEPS]=[keeper];
  const see=()=>h.load('territory.intel').observe(mid.room,state());
  for(const r of [home,mid,end])h.load('territory.intel').observe(r.room,state());
  const c=h.addWorker(mid.room,'probe');c.memory={role:'scout',home:a};c.pos=position(10,10,b);c.hits=100;
  const travel=()=>h.load('movement.remote').travel(c,d,state(),true);
  const route=scout=>h.load('movement.remote').route(a,d,state(),a,scout);
  return {h,mid,home,c,state,keeper,lair,see,travel,route};
}

test('only a routine scout can transit, and independent core and raid evidence closes it at once',()=>{
  const {h,mid,state,see,route}=world();
  assert.equal(route(true)?.length,2);assert.equal(route(false),null);
  assert.equal(h.load('operations.survey').distances(state(),[a])[d],2);
  const structures=mid.objects[h.constants.FIND_STRUCTURES];
  structures.push({id:'core',structureType:'invaderCore',pos:position(20,12,b),level:3,ticksToDeploy:50});
  h.Game.time++;see();assert.equal(route(true),null);
  structures.pop();h.Game.time++;see();assert.ok(route(true));
  mid.objects[h.constants.FIND_HOSTILE_CREEPS].push({id:'raid',owner:{username:'Invader'},pos:position(42,25,b),body:[{type:'heal',hits:100}]});
  h.Game.time++;see();assert.equal(route(true),null);
  assert.equal(state().keeper,undefined);
});

test('a moving Keeper invalidates a cached path, including diagonal range and penalty bands',()=>{
  const {h,c,keeper,see,travel}=world();
  let calls=0;
  h.context.PathFinder.search=(from,goal,opts)=>{
    calls++;const costs=opts.roomCallback(b),x=keeper.pos.x,y=keeper.pos.y;
    assert.equal(costs.get(x-4,y-4),255);
    assert.ok(costs.get(x-5,y)>costs.get(x-6,y));assert.ok(costs.get(x-6,y)>1);
    return {incomplete:false,path:[position(calls===1?11:9,10,b),position(1,24,d)]};
  };
  assert.equal(travel(),0);h.Game.time++;see();assert.equal(travel(),0);assert.equal(calls,1);
  keeper.pos=position(15,14,b);h.Game.time++;see();assert.equal(travel(),0);
  assert.equal(calls,2);assert.equal(c.calls.at(-1).path[0].x,9);
});

test('imminent spawn protects the lair-to-source approach even through fatigue and a global reset',()=>{
  const {h,c,see,travel,lair}=world();
  c.fatigue=3;assert.equal(travel(),h.constants.ERR_TIRED);
  h.reset();c.fatigue=0;h.Game.time+=3;lair.ticksToSpawn=2;see();
  h.context.PathFinder.search=(from,goal,opts)=>{
    const costs=opts.roomCallback(b);
    assert.equal(costs.get(16,26),255);
    assert.equal(costs.get(23,21),255);
    return {incomplete:false,path:[position(11,10,b),position(1,24,d)]};
  };
  assert.equal(travel(),0);
});

test('a trapped scout can move outward within the hard buffer but cannot step into an occupied tile',()=>{
  const {h,keeper,c,see,state,mid}=world();
  keeper.pos=position(14,14,b);c.pos=position(12,12,b);
  const blocker=h.addWorker(mid.room,'other');blocker.pos=position(11,11,b);
  mid.objects[h.constants.FIND_CREEPS]=[c,blocker];see();
  h.load('operations.scout').run(c,state());
  const step=c.calls.at(-1)?.path?.[0];
  assert.ok(step&&step.getRangeTo(keeper.pos)>2);
  assert.notEqual(step.getRangeTo(blocker.pos),0);
  assert.equal(c.memory.task,'SCOUT_EVADE');
});

test('a narrow unsafe gap waits without a wall proposal or a repeated search each tick',()=>{
  const {h,travel,c,see}=world();
  let calls=0;
  h.context.PathFinder.search=()=>{calls++;return {incomplete:true,path:[],ops:120};};
  for(let i=0;i<4;i++){
    h.Game.time++;see();assert.equal(travel(),h.constants.ERR_BUSY);
    assert.equal(c.memory.moveReason,'WAIT_DANGER');
  }
  assert.equal(calls,2);assert.equal(c.calls.length,0);
});

test('a stale Keeper arrival blocks both sides near known danger and requires resource evidence',()=>{
  const {h,home,mid,c,keeper,travel,see,state,route}=world();
  keeper.pos=position(2,10,b);see();delete h.Game.rooms[b];h.Game.time++;
  c.room=home.room;c.pos=position(48,10,a);
  h.context.PathFinder.search=(from,goal,opts)=>{
    assert.equal(opts.roomCallback(a).get(49,10),255);
    assert.equal(opts.roomCallback(b).get(0,10),255);
    return {incomplete:false,path:[position(48,11,a),position(0,26,b)]};
  };
  assert.equal(travel(),0);
  state().intel[b].outpost.sites=[];h.Game.time++;
  assert.equal(route(true),null);
});

test('when a corridor closes the scout backs out through the last safe crossing',()=>{
  const {h,c,state,see}=world();
  const survey=h.load('operations.survey');
  c.memory.surveyTrack={room:b,x:10,y:10,moved:200,advanced:200,best:100,crossings:[{from:a,to:b,tick:196}]};
  state().intel[d].lastSeen=0;delete h.Game.rooms[d];
  survey.claim(c,state(),d,'routine');
  const calls=[];
  h.context.PathFinder.search=(from,goal)=>{
    calls.push(goal.pos.roomName);
    return goal.pos.roomName===a?{incomplete:false,path:[position(9,10,b),position(48,10,a)]}:
      {incomplete:true,path:[],ops:100};
  };
  h.Game.time++;see();
  h.load('operations.scout').run(c,state());
  assert.equal(c.memory.task,'SCOUT_BACKTRACK');
  assert.equal(c.memory.targetRoom,undefined);
  assert.equal(c.calls.at(-1).path.at(-1).roomName,a);
  assert.deepEqual(calls,[d,d,a]);
  assert.equal(state().survey.edges[b+'/'+d],undefined);
});

test('no escape through an occupied or closed retreat, even when already inside a spawn buffer',()=>{
  const {h,c,state,see,mid,lair}=world();
  c.pos=position(18,21,b);lair.ticksToSpawn=2;see();
  mid.room.getTerrain=()=>({get:()=>1});
  h.load('operations.scout').run(c,state());
  assert.equal(c.memory.moveReason,'WAIT_DANGER');
  assert.equal(c.calls.length,0);
  h.Game.time++;see();mid.room.getTerrain=()=>({get:(x,y)=>x===18&&y===20?0:1});
  h.load('operations.scout').run(c,state());
  assert.equal(c.calls.at(-1)?.path?.[0]?.y,20);
});
