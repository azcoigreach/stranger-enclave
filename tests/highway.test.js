'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,position}=require('./harness');
const south=['E47S19','E47S20','E48S20','E48S19','E49S19'];
const east=['E49S15','E50S15','E50S14','E49S14'];
const corner=['E49S19','E49S20','E50S20','E50S19','E50S18','E49S18'];

function world(route,...alternatives){
  const h=harness(),home=h.addRoom(route[0],{level:4}).room;
  const m=h.load('core.memory').initialize(),p=h.load('territory.policy');
  const exits={};
  for(const line of [route,...alternatives])for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],u=p.coordinates(a),v=p.coordinates(b);
    const side=v.x>u.x?3:v.x<u.x?7:v.y>u.y?5:1;
    (exits[a]||={})[side]=b;
    (exits[b]||={})[(side+3)%8+1]=a;
  }
  h.Game.map.describeExits=n=>exits[n]||{};
  let searches=0;
  h.Game.map.findRoute=(from,to,opts)=>{
    searches++;
    const queue=[[from,[]]],seen=new Set([from]);
    for(const [room,path] of queue)for(const [exit,next] of Object.entries(exits[room]||{})){
      if(seen.has(next)||opts.routeCallback(next,room)===Infinity)continue;
      const steps=[...path,{exit:Number(exit),room:next}];
      if(next===to)return steps;
      queue.push([next,steps]);seen.add(next);
    }
    return -2;
  };
  m.colonies[home.name]={lastSeen:1,level:4};
  h.load('territory.intel').observe(home,m);
  const visit=n=>{
    if(!h.Game.rooms[n]){
      const {room,spawn,objects}=h.addRoom(n);
      delete h.Game.spawns[spawn.name];delete room.controller;
      objects[h.constants.FIND_STRUCTURES]=[];
    }
    h.load('territory.intel').observe(h.Game.rooms[n],h.Memory.enclave);
    return h.Game.rooms[n];
  };
  const step=()=>{h.context.PathFinder.search=(from,{pos})=>({incomplete:false,path:[position(21,23,pos.roomName)],cost:1});};
  step();
  return {h,m,p,home,visit,step,exits,searches:()=>searches};
}

for(const line of [south,east,corner])for(const route of [line,[...line].reverse()]){
  test('survey and movement agree on '+route.join(' → '),()=>{
    const {h,m,home,visit,step}=world(route),target=route.at(-1);
    const c=h.addWorker(home,'scout');c.memory.role='scout';
    m.colonies[home.name].expansion={resurvey:[target]};
    assert.equal(h.load('operations.survey').distances(m,[home.name])[target],route.length-1);
    assert.deepEqual(Object.keys(m.intel),[home.name]);
    for(const next of route.slice(1)){
      h.load('operations.scout').run(c,h.Memory.enclave);
      assert.equal(c.memory.targetRoom,target);
      assert.equal(c.calls.at(-1).path[0].roomName,next);
      h.Game.time++;c.room=visit(next);c.pos=position(0,24,next);
      h.reset();step();
      h.load('operations.scout').run(c,h.Memory.enclave);
      assert.equal(c.memory.task,'SCOUT_ENTER');
      assert.equal(c.calls.at(-1).path[0].roomName,next);
      if(next!==target)assert.equal(h.Memory.enclave.survey.leases[target].scout,c.name);
      assert.equal(h.Memory.enclave.intel[next].lastSeen,h.Game.time);
      c.pos=position(1,24,next);h.Game.time++;
    }
    assert.equal(h.Memory.enclave.survey.loops,0);
    const move=h.load('movement.remote');
    assert.deepEqual(Array.from(move.route(target,home.name,h.Memory.enclave,home.name,false),s=>s.room),route.slice(0,-1).reverse());
  });
}

test('only an observed safe ring supports ordinary crews, with interior preference and live invalidation',()=>{
  const direct=['E47S19','E48S19','E49S19'],{h,m,home,visit,searches}=world(south,direct);
  const target=direct[2],move=h.load('movement.remote');
  visit(target);visit(direct[1]);
  const get=()=>move.route(home.name,target,m,home.name,false)?.map(s=>s.room);
  assert.deepEqual(get(),direct.slice(1));
  h.Game.time++;get();assert.equal(searches(),1);
  delete m.intel[direct[1]];
  assert.equal(get(),undefined);
  visit(direct[1]);south.slice(1,3).forEach(visit);
  m.intel[direct[1]].unsafeUntil=100;
  assert.equal(get(),undefined); // both routes share this room
  delete m.intel[direct[1]].unsafeUntil;
  const blocked={[home.name+'/'+direct[1]]:100};
  assert.deepEqual(move.route(home.name,target,m,home.name,false,blocked).map(s=>s.room),south.slice(1));
  assert.deepEqual(get(),direct.slice(1));
  m.intel[south[1]].reservation='other';m.intel[south[1]].reservationUntil=100;
  assert.equal(move.route(home.name,target,m,home.name,false,blocked),null);
});

test('a blocked highway approach cools in one direction and leaves a detour through the corner',()=>{
  const alt=['E49S19','E50S19','E50S18','E49S18'];
  const {h,m,home,visit}=world(corner,alt);
  const c=h.addWorker(visit('E50S19'),'scout');c.memory.role='scout';c.memory.home=home.name;
  const survey=h.load('operations.survey');
  survey.blockEdge(c,m,'E50S19','E49S19','BLOCKED_APPROACH');
  assert.equal(survey.distances(m,['E50S19'],m.survey.edges)[home.name],3);
  const move=h.load('movement.remote');
  assert.equal(move.route('E50S19',home.name,m,home.name,true,m.survey.edges)[0].room,'E50S20');
  assert.equal(survey.distances(m,[home.name],m.survey.edges).E50S19,1);
  h.Game.map.getRoomStatus=n=>({status:n==='E50S20'?'closed':'normal'});
  assert.equal(move.route('E50S19',home.name,m,home.name,true,m.survey.edges),null);
});

test('canceled support and mining crews return from the highway after a reset',()=>{
  for(const role of ['claimer','supply','pioneer','remoteMiner','remoteHauler','reserver']){
    const {h,home,visit,step}=world(south);
    visit(south[1]);const c=h.addWorker(visit(south[2]),role,50);
    Object.assign(c.memory,{home:home.name,targetRoom:south[3],role,missionId:'expired'});
    h.reset();step();
    const service=role==='claimer'?'expansion.mission':['pioneer','supply'].includes(role)?'expansion.bootstrap':'operations.roles';
    h.load(service).run(c,h.Memory.enclave,new Map());
    assert.equal(c.calls.at(-1)?.path?.[0].roomName,south[1],role);
  }
});

test('ring vision never confers colony, survey objective, claim, mining, wall or combat authority',()=>{
  const {h,m,home,visit}=world(south),ring=south[1],room=visit(ring);
  room.controller={my:false,pos:position(25,25,ring)};
  h.tick();
  assert.ok(m.intel[ring]);
  assert.equal(m.intel[ring].claimSurvey,undefined);
  assert.equal(m.colonies[ring],undefined);
  assert.ok(!m.claimRanking.rooms.some(r=>r.name===ring));
  assert.equal(h.load('expansion.mission').assess(m,home.name,ring).reason,'ROUTE_OR_SURVEY');
  assert.equal(h.load('operations.passage').removable({hits:10,hitsMax:20,pos:position(7,8,ring)},room,m),false);
  assert.equal(h.load('operations.corridor').search(home.controller.pos,room.controller.pos,1,m,home.name,ring),null);
  const c=h.addWorker(room,'intruder');Object.assign(c.memory,{home:home.name,targetRoom:ring,role:'remoteMiner',sourceId:'source-'+ring});
  m.colonies[home.name].expansion={remotes:[{room:ring,reason:'ACTIVE',sourceId:c.memory.sourceId}]};
  h.load('operations.roles').run(c,m,new Map());
  assert.ok(!c.calls.some(call=>call.action==='harvest'));
  assert.equal(h.load('operations.survey').claim(c,m,ring,'routine'),false);
  assert.equal(room.siteCalls.length,0);
});

test('all quadrants, intersections and signed zero crossings use exactly one perimeter',()=>{
  const {p}=world(south);
  for(const anchor of ['E47S19','W23S8','E3N34','W9N9','E1S1']){
    const b=p.blockFor(anchor);
    let inside=0,ring=0;
    for(let x=b.minX-2;x<=b.maxX+2;x++)for(let y=b.minY-2;y<=b.maxY+2;y++){
      const name=p.roomName(x,y);
      inside+=Number(p.contains(name,b));ring+=Number(p.highway(name,b));
      assert.equal(p.operational(name,b),x>=b.minX-1&&x<=b.maxX+1&&y>=b.minY-1&&y<=b.maxY+1);
    }
    assert.equal(inside,81);assert.equal(ring,40);
  }
  const shifted={minX:-9,maxX:-1,minY:0,maxY:8};
  assert.ok(p.highway('E0N0',shifted));assert.ok(!p.operational('E1N0',shifted));
});

test('returning crews remember a physically blocked exit and retry through a safe highway',()=>{
  const {h,home,visit,step}=world(south,[south[0],south[3]]);
  south.slice(1).forEach(visit);
  const c=h.addWorker(h.Game.rooms[south[3]],'carrier',50);
  Object.assign(c.memory,{role:'remoteHauler',home:home.name,targetRoom:south[3]});
  const run=()=>h.load('operations.roles').run(c,h.Memory.enclave,new Map());
  h.context.PathFinder.search=()=>({incomplete:true,path:[],cost:0});
  run();assert.equal(c.calls.length,0);
  h.reset();step();h.Game.time++;
  run();assert.equal(c.memory.moveGoal.roomName,south[2]);
  h.Game.time+=25;run();assert.equal(c.memory.moveGoal.roomName,home.name);
});

test('a dangerous interior shortcut and a closed highway force independent replans',()=>{
  const direct=['E47S19','E48S19','E49S19'];
  const around=['E47S19','E47S20','E48S20','E49S20','E49S19'];
  const {h,m,home,visit,exits}=world(direct,around);
  [...direct.slice(1),...around.slice(1)].forEach(visit);
  const route=()=>h.load('movement.remote').route(home.name,direct[2],m,home.name,false);
  assert.equal(route().length,2);
  m.intel.E48S19.npc=true;
  assert.deepEqual(route().map(step=>step.room),around.slice(1));
  delete exits.E48S20[3];h.Game.time++;
  assert.equal(route(),null);
  m.intel.E48S19.npc=false;
  assert.equal(route().length,2);
});

test('the second highway is never a shortcut, observation or destination',()=>{
  const outside=['E47S19','E47S20','E47S21','E48S21','E48S20','E48S19'];
  const {h,m,home,visit}=world(outside);
  outside.slice(1).forEach(visit);
  assert.equal(m.intel.E47S21,undefined);
  assert.equal(h.load('operations.survey').distances(m,[home.name]).E48S19,undefined);
  const move=h.load('movement.remote');
  for(const dest of ['E47S20','E47S21','E48S19'])
    assert.equal(move.route(home.name,dest,m,home.name,true),null);
  assert.equal(move.route('E47S21',home.name,m,home.name,true),null);
});

test('combat, civilian evacuation and expedition corridors keep their distinct safety gates',()=>{
  const {h,m,home,visit}=world(south);
  south.slice(1).forEach(visit);
  const defense=h.load('defense.movement'),corridor=h.load('operations.corridor');
  const from=home.controller.pos,to=position(25,25,south[3]);
  h.context.PathFinder.search=(origin,goal,opts)=>{
    assert.equal(opts.roomCallback('E47S21'),false);
    const matrix=opts.roomCallback(south[1]);
    if(matrix!==false)assert.equal(matrix.get(25,49),255);
    return {incomplete:matrix===false,path:[position(24,23,south[1])],cost:60};
  };
  const military=()=>corridor.search(from,to,1,m,home.name,to.roomName);
  const intercept=()=>defense.path(from,to,1,m,'test',true);
  const evacuate=()=>defense.path(to,from,2,m,'test',false,true);
  assert.ok(intercept());assert.ok(evacuate());assert.ok(military());
  m.intel[south[1]].lastSeen=-25;
  assert.equal(intercept(),null);assert.equal(evacuate(),null);assert.ok(military());
  m.intel[south[1]].unsafeUntil=50;
  assert.equal(military(),null);
  assert.equal(defense.path(from,position(25,25,south[1]),1,m,'test',true),null);
});

test('highway reversal detection survives a reset without suppressing re-entry',()=>{
  const {h,home,visit}=world(south);
  const c=h.addWorker(home,'loop'),ring=visit(south[1]);
  c.memory.role='scout';
  for(const room of [home,ring,home,ring]){
    h.Game.time++;c.room=room;c.pos=position(25,room===home?49:0,room.name);
    h.load('operations.survey').progress(c,h.Memory.enclave);h.reset();
  }
  const m=h.Memory.enclave;
  assert.equal(m.survey.loops,1);
  assert.ok(m.survey.edges[home.name+'/'+ring.name]>h.Game.time);
  assert.equal(h.load('movement.remote').route(ring.name,home.name,m,home.name,true,m.survey.edges).length,1);
});

test('a recalled pioneer settles inside its sponsor after crossing the last exit',()=>{
  const {h,m,home}=world(south);
  const c=h.addWorker(home,'pioneer');c.memory.role='pioneer';
  c.pos=position(24,49,home.name);
  h.load('expansion.bootstrap').run(c,m);
  assert.equal(c.calls.at(-1)?.action,'path');
  assert.equal(c.memory.moveGoal.roomName,home.name);
});

test('a lost campaign does not strand a highway crew or authorize combat',()=>{
  const {h,m,home,visit}=world(south);
  const c=h.addWorker(visit(south[1]),'orphan');
  Object.assign(c.memory,{role:'campaignSkirmisher',home:home.name,targetRoom:south[3]});
  h.tick();
  assert.equal(c.memory.task,'MISSION_RETURN');
  assert.equal(c.memory.moveGoal.roomName,home.name);
  assert.ok(!m.campaign&&!m.defense.rooms[south[1]]);
  assert.deepEqual(c.calls.map(call=>call.action),['path']);
});

test('armed highway contact preempts the civilian turn without funding a new incident',()=>{
  const {h,m,home,visit}=world(south),ring=visit(south[1]);
  const c=h.addWorker(ring,'supply',50);
  Object.assign(c.memory,{role:'supply',home:home.name,targetRoom:south[3]});
  const enemy={id:'raid',body:[{type:'attack',hits:100}],pos:position(28,25,ring.name),
    getActiveBodyparts:type=>Number(type==='attack'),owner:{username:'Invader'}};
  const find=ring.find;
  ring.find=k=>k===h.constants.FIND_HOSTILE_CREEPS?[enemy]:find(k);
  h.tick();
  assert.equal(c.memory.task,'DEFENSE_EVACUATE');
  assert.ok(!m.defense.rooms[ring.name]);
  assert.deepEqual(c.calls.map(call=>call.action),['path']);
});

test('fresh highway evidence connects an interior claim without adding highway candidates',()=>{
  const {h,m,home,visit}=world(south);
  south.slice(1).forEach(visit);
  const ranking=h.load('expansion.ranking');
  const target=south[3],info=m.intel[target];
  info.kind='controller';info.controller={x:20,y:20};
  info.claimSurvey={tick:1,site:{space:20,travel:20,perimeter:12}};
  const status=()=>{
    ranking.update(m);
    assert.equal(m.claimRanking.rooms.length,81);
    return m.claimRanking.rooms.find(r=>r.name===target).status;
  };
  assert.equal(ranking.distances(m,home.name,'test').get(target),3);
  assert.equal(status(),'eligible');
  m.intel[south[1]].lastSeen=-501;
  assert.equal(status(),'inaccessible');
  assert.equal(h.load('movement.remote').route(home.name,target,m,home.name,false),null);
  assert.ok(h.load('movement.remote').route(home.name,target,m,home.name,true));
});
