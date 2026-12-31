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
  const blocked=c.memory.scoutBlockedExits;
  assert.equal(survey.distances(m,['E50S19'],m.survey.edges)[home.name],1);
  assert.equal(survey.distances(m,['E50S19'],blocked)[home.name],3);
  const move=h.load('movement.remote');
  assert.equal(move.route('E50S19',home.name,m,home.name,true,blocked)[0].room,'E50S20');
  assert.equal(survey.distances(m,[home.name],blocked).E50S19,1);
  h.Game.map.getRoomStatus=n=>({status:n==='E50S20'?'closed':'normal'});
  assert.equal(move.route('E50S19',home.name,m,home.name,true,blocked),null);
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
  assert.deepEqual(Object.keys(m.survey.edges),[]);
  assert.ok(c.memory.scoutBlockedExits[home.name+'/'+ring.name]>h.Game.time);
  assert.equal(h.load('movement.remote').route(ring.name,home.name,m,home.name,true,c.memory.scoutBlockedExits).length,1);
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

const split='E41S14',west='E40S14',north='E41S13',eastExit='E42S14',southExit='E41S15';
function dividedRoom(reverse,legacy){
  const w=world([southExit,split,west],[split,north],[split,eastExit]);
  const {h,m,home,visit}=w;
  h.Game.time=1000;
  const room=visit(split);
  visit(west);
  const scouts=[['23972',1,22,west,[north,eastExit,southExit]],['23996',27,28,southExit,[west]]]
    .map(([name,x,y,from,blocked])=>{
      const c=h.addWorker(room,name);
      c.pos=position(x,y,split);
      c.memory={role:'scout',home:home.name,task:'SCOUT_WAIT_ROUTE',
        surveyTrack:{room:split,x,y,moved:36,best:100,advanced:36,reason:'BLOCKED_APPROACH',
          crossings:[{from,to:split,tick:35}]}};
      for(const to of blocked){
        if(legacy){
          const edge=split+'/'+to;
          (c.memory.scoutBlockedExits||={})[edge]=1400;
          (m.survey||={edges:{},leases:{},loops:0,campaignAfter:0}).edges[edge]=1400;
        }else h.load('operations.survey').blockEdge(c,m,split,to,'BLOCKED_APPROACH');
      }
      return c;
    });
  let open=false,searches=0;
  const run=()=>{
    h.reset();h.Game.time++;
    h.context.PathFinder.search=(from,{pos})=>{
      searches++;
      const allowed=open||from.roomName!==split||pos.roomName===split||(from.x<10)===(pos.roomName===west);
      return {incomplete:!allowed,path:allowed?[position(25,24,pos.roomName)]:[],cost:1};
    };
    for(const c of reverse?[...scouts].reverse():scouts)h.load('operations.scout').run(c,h.Memory.enclave);
  };
  return {...w,scouts,run,open:()=>{open=true;},count:()=>searches};
}

for(const legacy of [false,true])for(const reverse of [false,true])
  test('E41S14 split exits recover after reset, legacy='+legacy+', reverse='+reverse,()=>{
    const {h,scouts:[a,b],run,visit}=dividedRoom(reverse,legacy);
    if(legacy){
      run();
      assert.equal(a.calls.length+b.calls.length,0);
      assert.equal(Object.keys(h.Memory.enclave.survey.edges).length,4);
      h.Game.time=1398;run();
      assert.equal(a.calls.length+b.calls.length,0);
    }
    run();
    assert.equal(a.calls.at(-1)?.path.at(-1).roomName,west);
    assert.equal(a.memory.task,'SCOUT_BACKTRACK');
    assert.equal(a.memory.targetRoom,undefined);
    assert.ok([north,eastExit].includes(b.memory.targetRoom));
    assert.equal(b.calls.at(-1).path.at(-1).roomName,b.memory.targetRoom);
    assert.deepEqual(Object.keys(h.Memory.enclave.survey.edges),[]);
    assert.equal(Object.keys(a.memory.scoutBlockedExits).length,3);
    assert.equal(Object.keys(b.memory.scoutBlockedExits).length,1);
    a.room=visit(west);a.pos=position(49,22,west);run();
    assert.equal(a.memory.task,'SCOUT_ENTER');
    a.pos=position(48,22,west);a.calls.length=0;run();
    assert.equal(a.calls.length,0,'do not immediately reverse the recovery');
    assert.ok(a.memory.scoutBlockedExits[west+'/'+split]>h.Game.time);
  });

test('an unsafe backtrack stays closed to both scouts, even after a wall opens',()=>{
  const {h,m,scouts:[a,b],run,open}=dividedRoom(false,false);
  const survey=h.load('operations.survey'),edge=split+'/'+west;
  survey.blockEdge(b,m,split,west,'UNSAFE_ENTRY');
  run();
  assert.equal(a.calls.length,0);
  assert.equal(a.memory.task,'SCOUT_WAIT_ROUTE');
  assert.equal(a.memory.surveyTrack.recovery.reason,'RETURN_BLOCKED');
  assert.equal(a.memory.surveyTrack.recovery.action,'RECHECK');
  const state=h.Memory.enclave;
  open();h.load('operations.survey').reopened(split,state);
  assert.ok(state.survey.edges[edge]>h.Game.time);
  assert.deepEqual(Object.keys(a.memory.scoutBlockedExits),[]);
  run();
  assert.ok([north,eastExit].includes(a.memory.targetRoom));
  assert.equal(a.calls.at(-1).path.at(-1).roomName,a.memory.targetRoom);
});

test('fresh danger cancels a return in flight, clearing it permits a retry',()=>{
  const {h,scouts:[a],run}=dividedRoom(true,false);
  run();assert.equal(a.calls.length,1);
  h.Memory.enclave.intel[west].unsafeUntil=h.Game.time+2;
  run();assert.equal(a.calls.length,1);
  assert.equal(a.memory.surveyTrack.recovery.reason,'RETURN_UNSAFE');
  assert.equal(a.memory.surveyTrack.recovery.retryAt,h.Memory.enclave.intel[west].unsafeUntil);
  run();assert.equal(a.calls.length,2);
});

test('a stalled backtrack stops searching, expires and retries after a reset',()=>{
  const {h,scouts:[a,b],run,count}=dividedRoom(false,false);
  b.spawning=true;
  const limit=h.load('core.config').intervals.scoutStall;
  for(let i=0;i<=limit;i++)run();
  assert.equal(a.calls.length,limit);
  const until=a.memory.scoutBlockedExits[split+'/'+west],before=count();
  assert.ok(until>h.Game.time);
  assert.equal(a.memory.surveyTrack.recovery.retryAt,until);
  for(let i=0;i<5;i++)run();
  assert.equal(count(),before);
  h.Game.time=until-1;run();
  assert.equal(a.memory.scoutBlockedExits[split+'/'+west],undefined);
  assert.ok(a.calls.length>limit||a.memory.moveReason==='NO_COMPLETE_ROUTE');
});

test('a scout stranded on the highway avoids repeated room searches while its route home is blocked',()=>{
  const {h,scouts:[a,b],visit,run,searches}=dividedRoom(false,false);
  b.spawning=true;
  run();
  a.room=visit(west);a.pos=position(49,22,west);run();
  a.pos=position(48,22,west);
  const before=searches();
  for(let i=0;i<15;i++)run();
  assert.equal(searches(),before);
  assert.equal(a.memory.surveyTrack.recovery.reason,'NO_ROUTE_HOME');
});

test('legacy cleanup retains shared unsafe evidence and unrelated restrictions',()=>{
  const {h,m,scouts:[a],run}=dividedRoom(true,true);
  const unrelated=eastExit+'/'+split;
  m.survey.edges[unrelated]=1400;
  m.intel[west].unsafeUntil=1300;
  run();
  assert.deepEqual(Object.keys(h.Memory.enclave.survey.edges).sort(),[west,north,eastExit,southExit].map(to=>split+'/'+to).concat(unrelated).sort());
  assert.equal(a.calls.length,0);
});

test('a scout cannot use a private failed approach for a campaign probe',()=>{
  const {h,scouts:[a,b]}=dividedRoom(false,false);
  const survey=h.load('operations.survey'),state=h.Memory.enclave;
  h.load('operations.corridor').search=()=>({path:[position(22,49,north)]});
  assert.equal(survey.reconPath(a.pos,state,southExit,north,a.memory.scoutBlockedExits),null);
  assert.equal(survey.reconPath(b.pos,state,southExit,north,b.memory.scoutBlockedExits).path[0].roomName,north);
});

test('a failed probe retries locally without a search every tick or delaying a peer',()=>{
  const {h,m,scouts:[a,b]}=dividedRoom(false,false);
  const survey=h.load('operations.survey');
  m.campaign={home:southExit,recon:north,phase:'survey'};
  m.intel[north]={kind:'controller',lastSeen:1,owner:'opponent'};
  let calls=0;
  h.load('operations.corridor').search=()=>{calls++;return {path:[position(22,49,north)]};};
  survey.choose(a,m);
  const before=calls;
  assert.ok(before>0);
  h.Game.time++;survey.choose(a,m);
  assert.equal(calls,before);
  survey.choose(b,m);
  assert.equal(m.survey.leases[north].scout,b.name);
});

test('a later physical failure cannot erase a possible earlier unsafe crossing during migration',()=>{
  const {h,m,scouts:[a]}=dividedRoom(false,true);
  const hazard=west+'/'+split;
  a.memory.surveyTrack.crossings=[{from:west,to:split,tick:810}];
  a.memory.scoutBlockedExits[hazard]=m.survey.edges[hazard]=1310;
  const survey=h.load('operations.survey');
  survey.registry(m);
  assert.equal(m.survey.edges[hazard],1310);
  survey.reopened(west,m);
  assert.equal(m.survey.edges[hazard],1310);
  h.Game.time=1310;
  assert.equal(survey.clean(m).edges[hazard],undefined);
});

test('an unsafe last reason cannot identify the authors of old shared deadlines',()=>{
  const {h,m,scouts:[a]}=dividedRoom(false,true);
  const hazard=west+'/'+split;
  a.memory.surveyTrack.reason='UNSAFE_ENTRY';
  a.memory.scoutBlockedExits[hazard]=m.survey.edges[hazard]=1035;
  h.load('operations.survey').registry(m);
  assert.equal(m.survey.edges[hazard],1035);
  for(const to of [north,eastExit,southExit])assert.equal(m.survey.edges[split+'/'+to],1400);
});

test('campaign searches take a safe detour around a blocked exit without delaying a peer',()=>{
  const side='E42S13',w=world([southExit,split,north],[split,eastExit,side,north]);
  const {h,m,visit}=w;
  for(const room of [split,eastExit,side,north])visit(room);
  const survey=h.load('operations.survey'),origin=position(20,20,split),edge=split+'/'+north;
  let count=0;
  h.context.PathFinder.search=(from,goal,opts)=>{
    count++;
    const costs=opts.roomCallback(split);
    if(costs.get(22,0)!==255)return {path:[position(22,49,north)]};
    assert.notEqual(costs.get(49,23),255);
    return {path:[position(0,23,eastExit),position(20,49,side),position(49,17,north)]};
  };
  const probe=blocks=>survey.reconPath(origin,m,southExit,north,blocks)?.path[0].roomName;
  const blocks={[edge]:h.Game.time+20};
  assert.equal(probe(blocks),eastExit);
  assert.equal(probe(),north);
  survey.registry(m).edges[edge]=h.Game.time+40;
  assert.equal(probe(),eastExit);
  h.Game.time+=40;
  assert.equal(probe(blocks),north);
  assert.equal(count,4);
});

test('a resolved idle return stays consumed after cooldown and reset until new evidence',()=>{
  const {h,scouts:[a,b],visit,run}=dividedRoom(false,false);
  b.spawning=true;
  const room=visit(north);
  visit(eastExit);
  a.memory.surveyTrack.crossings=[{from:north,to:split,tick:35}];
  delete a.memory.scoutBlockedExits[split+'/'+north];
  a.memory.scoutBlockedExits[north+'/E42S13']=1500;
  // Allow the fixture pathfinder to follow this interior entry.
  a.pos=position(22,22,split);
  run();assert.equal(a.memory.task,'SCOUT_BACKTRACK');
  a.room=room;a.pos=position(22,49,north);run();
  a.pos=position(22,48,north);a.calls.length=0;
  h.Game.time=a.memory.scoutBlockedExits[north+'/'+split];
  run();
  assert.equal(a.memory.task,'SCOUT_WAIT_ROUTE');
  assert.equal(a.memory.surveyTrack.recovery.reason,'RETURN_COMPLETE');
  assert.equal(a.calls.length,0);
  h.load('operations.survey').reopened(split,h.Memory.enclave);
  run();assert.equal(a.memory.task,'SCOUT_BACKTRACK');
});

test('the reverse exclusion does not close the arrival side of a campaign path',()=>{
  const {h,m,visit}=world([southExit,split,north]);
  visit(split);visit(north);
  h.context.PathFinder.search=(from,goal,opts)=>{
    const closed=opts.roomCallback(north).get(23,49)===255;
    return {incomplete:closed,path:closed?[]:[position(23,49,north)]};
  };
  const reverse={[north+'/'+split]:h.Game.time+15};
  const path=h.load('operations.survey').reconPath(position(23,22,split),m,southExit,north,reverse);
  assert.equal(path?.path[0].roomName,north);
});

test('emergency withdrawal can ignore private failures but must retain shared warnings',()=>{
  const {h,m,visit}=world([southExit,split]);
  const c=h.addWorker(visit(split),'retreat');
  c.memory={role:'scout',home:southExit,task:'SCOUT_RETREAT',scoutBlockedExits:{[split+'/'+southExit]:50}};
  m.intel[split].unsafeUntil=140;
  const state=h.load('operations.survey').registry(m);
  state.edges[split+'/'+southExit]=20;
  const travel=()=>h.load('movement.remote').travel(c,southExit,m,true);
  assert.equal(travel(),h.constants.ERR_NO_PATH);
  assert.equal(c.calls.length,0);
  h.Game.time=20;c.memory.task='SCOUT_RETREAT';
  assert.equal(travel(),h.constants.OK);
  assert.equal(c.calls.at(-1).path[0].roomName,southExit);
});

test('a blocked transit crossing gets one reroute without closing the incoming side',()=>{
  const side='E42S13',{h,m,visit}=world([southExit,split,north],[split,eastExit,side,north]);
  for(const room of [split,eastExit,side,north])visit(room);
  let searches=0;
  h.context.PathFinder.search=(from,goal,opts)=>{
    searches++;
    const costs=opts.roomCallback(split);
    assert.notEqual(costs.get(23,49),255);
    const path=[position(23,49,split)];
    if(costs.get(22,0)===255)path.push(position(0,23,eastExit),position(20,49,side));
    path.push(position(22,49,north));
    return {path};
  };
  const blocked={[split+'/'+north]:20,[split+'/'+southExit]:20};
  const path=h.load('operations.survey').reconPath(position(23,22,southExit),m,southExit,north,blocked);
  assert.equal(path?.path[1].roomName,eastExit);
  assert.equal(searches,2);
});

test('the campaign lease and first movement use the same validated probe',()=>{
  const {h,m,scouts:[,b]}=dividedRoom(false,false);
  m.campaign={home:southExit,recon:north,phase:'survey'};
  m.intel[north]={kind:'controller',lastSeen:1,owner:'opponent'};
  const corridor=h.load('operations.corridor');
  let probes=0;
  corridor.search=origin=>{
    if(origin.roomName===split)probes++;
    return {path:[position(22,49,north)]};
  };
  h.load('operations.scout').run(b,m);
  assert.equal(b.memory.task,'CAMPAIGN_RECON');
  assert.equal(b.calls.at(-1).path[0].roomName,north);
  assert.equal(probes,1);
  h.Game.time++;
  h.load('operations.scout').run(b,m);
  assert.equal(probes,2,'the next tick must recheck the path');
});

test('an active highway backtrack survives home restoration and rechecks the recorded hop',()=>{
  const {h,m,home,visit}=world([southExit,split,west],[west,'E40S13']);
  h.Game.time=500;
  const prior='E40S13',ring=visit(west);
  visit(prior);visit(split);
  const c=h.addWorker(ring,'return');
  c.pos=position(24,20,west);
  c.memory={role:'scout',home:home.name,scoutBlockedExits:{[west+'/'+split]:900},
    surveyTrack:{room:west,x:24,y:20,moved:500,best:100,advanced:500,crossings:[{from:prior,to:west,tick:490}]}};
  home.controller.my=false;
  m.intel[southExit].lastSeen=500;
  const run=()=>h.load('operations.scout').run(c,h.Memory.enclave);
  run();assert.equal(c.memory.task,'SCOUT_BACKTRACK');
  home.controller.my=true;
  const search=h.context.PathFinder.search;
  h.reset();h.context.PathFinder.search=search;h.Game.time++;
  run();assert.equal(c.memory.task,'SCOUT_BACKTRACK');
  assert.equal(c.calls.at(-1).path[0].roomName,prior);
  h.Memory.enclave.intel[prior].unsafeUntil=700;h.Game.time++;
  run();assert.equal(c.memory.task,'SCOUT_WAIT_ROUTE');
  assert.equal(c.memory.surveyTrack.recovery.reason,'RETURN_UNSAFE');
  assert.equal(c.calls.length,2);
});

test('a physically impassable highway return cools only that approach and stops repeated searches',()=>{
  const {h,m,home,visit}=world([southExit,split,west]);
  h.Game.time=500;
  visit(split);
  const c=h.addWorker(visit(west),'trapped');
  c.memory={role:'scout',home:home.name};
  c.pos=position(24,20,west);
  let searches=0;
  h.context.PathFinder.search=()=>{searches++;return {incomplete:true,path:[]};};
  const run=()=>h.load('operations.scout').run(c,m);
  run();assert.equal(c.memory.task,'SCOUT_WAIT_ROUTE');
  assert.equal(c.memory.surveyTrack.recovery.reason,'RETURN_BLOCKED');
  assert.equal(c.memory.surveyTrack.recovery.retryAt,c.memory.scoutBlockedExits[west+'/'+split]);
  assert.deepEqual(Object.keys(m.survey.edges),[]);
  const count=searches;assert.ok(count>0);
  for(let i=0;i<10;i++){h.Game.time++;run();}
  assert.equal(searches,count);
  assert.equal(c.memory.surveyTrack.recovery.reason,'NO_ROUTE_HOME');
  assert.equal(c.memory.surveyTrack.recovery.retryAt,c.memory.scoutBlockedExits[west+'/'+split]);
  m.survey.edges[west+'/'+split]=1200;
  h.Game.time++;run();
  assert.equal(c.memory.surveyTrack.recovery.retryAt,1200);
  assert.equal(searches,count);
});

test('a pending interior return survives the final deadline with no other objective',()=>{
  const {h,scouts:[a,b],visit,run,count}=dividedRoom(false,false);
  b.spawning=true;
  const limit=h.load('core.config').intervals.scoutStall;
  for(let i=0;i<=limit;i++)run();
  assert.equal(a.memory.surveyTrack.recovery.reason,'RETURN_STALLED');
  const until=a.memory.scoutBlockedExits[split+'/'+west],before=count();
  h.Game.time=until-2;
  // All the original approaches have expired. Keep the other exits fresh.
  visit(north);visit(eastExit);visit(split);
  run();
  assert.deepEqual(Object.keys(a.memory.scoutBlockedExits),[split+'/'+west]);
  assert.equal(a.memory.surveyTrack.recovery.retryAt,until);
  assert.equal(count(),before);
  run();
  assert.deepEqual(Object.keys(a.memory.scoutBlockedExits),[]);
  assert.equal(a.memory.task,'SCOUT_BACKTRACK');
  assert.equal(a.memory.surveyTrack.recovery.started,until);
  assert.equal(a.calls.at(-1).path.at(-1).roomName,west);
});

for(const warning of [1250,1650])for(const reverse of [false,true])
  test('legacy conflict keeps a live warning with a different deadline '+warning+', reverse='+reverse,()=>{
    const {h,m,scouts:[a,b],visit}=dividedRoom(false,true);
    const edge=split+'/'+north;
    b.room=visit(north);b.pos=position(25,48,north);
    b.memory.surveyTrack={room:north,x:25,y:48,moved:900,best:100,advanced:900,
      crossings:[{from:split,to:north,tick:warning-(warning>1500?1000:500)}]};
    b.memory.scoutBlockedExits[edge]=warning;
    // Numeric creep names always enumerate in ascending order.
    a.name='westScout';b.name='southScout';
    h.Game.creeps=Object.fromEntries((reverse?[b,a]:[a,b]).map(c=>[c.name,c]));
    assert.equal(m.survey.edges[edge],1400);
    const state=h.load('operations.survey').registry(m);
    assert.equal(state.edges[edge],Math.max(1400,warning));
    assert.equal(state.edges[split+'/'+eastExit],1400);
    assert.equal(a.memory.scoutBlockedExits[edge],1400+h.load('core.config').intervals.scoutReverse);
    h.Game.time=Math.max(1400,warning);
    assert.equal(h.load('operations.survey').clean(m).edges[edge],undefined);
  });

test('a dead scout can leave an unsafe warning with the exact deadline of a live physical failure',()=>{
  const {h,m,scouts:[a]}=dividedRoom(false,true);
  const edge=split+'/'+north;
  // No private record for the dead scout survives normal Memory cleanup.
  assert.equal(a.memory.scoutBlockedExits[edge],1400);
  const survey=h.load('operations.survey');
  assert.equal(survey.registry(m).edges[edge],1400);
  survey.reopened(split,m);
  h.Game.time=1399;
  assert.equal(survey.clean(m).edges[edge],1400);
  h.Game.time++;
  assert.equal(survey.clean(m).edges[edge],undefined);
});

test('a traffic jam on a recorded way back allows immediate movement once clear',()=>{
  const {h,scouts:[a,b]}=dividedRoom(false,false);
  b.spawning=true;
  const miner=h.addWorker(a.room,'stationary');miner.memory.role='miner';
  miner.pos=position(1,21,split);
  for(let i=0;i<=40;i++){
    if(i===15)h.reset();else h.persistMemory();
    h.Game.time++;
    if(i===40)miner.pos=position(4,20,split);
    h.context.PathFinder.search=(from,goal,opts)=>{
      const blocked=opts.roomCallback(split).get(1,21)===255;
      return {incomplete:blocked,path:blocked?[]:[position(1,21,split),position(0,21,split),position(49,21,west)]};
    };
    h.load('operations.scout').run(a,h.Memory.enclave);
    assert.equal(a.memory.task,'SCOUT_BACKTRACK','lost return at tick '+i);
    assert.equal(a.calls.length,i===40?1:0);
  }
});

function northPocket(reverse=false,reason='BLOCKED_APPROACH'){
  const here='E42S14',from='E42S13',other='E41S14',edge=here+'/'+from;
  const {h,m,home,visit}=world([other,here,from]);
  const room=visit(here),northRoom=visit(from);
  h.Game.time=80024256;
  const survey=h.load('operations.survey');
  const pair=[['32141',32],['32148',4]].map(([name,x])=>{
    const c=h.addWorker(room,name);
    c.memory={role:'scout',home:home.name};
    c.pos=position(20,40,here);
    survey.progress(c,m);survey.blockEdge(c,m,here,from,reason);
    c.room=northRoom;c.pos=position(x,48,from);
    return c;
  });
  h.Game.time=80024439;
  for(const c of pair)survey.progress(c,m);
  h.Game.time++;
  for(const c of pair){
    c.room=room;c.pos=position(c.pos.x,1,here);
    survey.progress(c,m);survey.blockEdge(c,m,here,other,'BLOCKED_APPROACH');
  }
  let count=0;
  function run(open=true){
    h.Game.time++;h.reset();
    h.context.PathFinder.search=(origin,goal)=>{
      count++;
      assert.equal(goal.pos.roomName,from);
      return {incomplete:!open,path:open?[position(origin.x,0,here),position(origin.x,49,from)]:[],ops:30};
    };
    for(const c of reverse?[...pair].reverse():pair)h.load('operations.scout').run(c,h.Memory.enclave);
  }
  return {h,pair,from,here,edge,run,northRoom,count:()=>count};
}

for(const reverse of [false,true])test('E42S14 retries an older physical approach after entering from the north, reverse='+reverse,()=>{
  const {h,pair,edge,here,from,run,northRoom,count}=northPocket(reverse);
  run();assert.equal(count(),2);
  for(const c of pair){
    assert.equal(c.memory.task,'SCOUT_BACKTRACK');
    assert.equal(c.calls.at(-1).path.at(-1).roomName,from);
    assert.equal(c.memory.scoutBlockedExits[edge],undefined);
    c.room=northRoom;c.pos=position(c.pos.x,48,from);
  }
  run();assert.equal(count(),2);
  for(const c of pair)assert.ok(c.memory.scoutBlockedExits[from+'/'+here]>h.Game.time);
});

test('a failed new approach spends one retry only, surviving resets and later ticks',()=>{
  const {pair,run,count,edge,h}=northPocket();
  run(false);assert.equal(count(),4);
  const until=pair[0].memory.scoutBlockedExits[edge];
  assert.equal(until,h.Game.time+500);
  for(let i=0;i<5;i++)run(false);
  assert.equal(count(),4);
  assert.equal(pair[0].memory.surveyTrack.recovery.retryAt,until);
});

for(const reason of ['ROOM_LOOP','EXIT_TILE_LOOP','BLOCKED_ENTRY','RETURN_STALLED'])
  test('a new crossing never bypasses '+reason,()=>{
    const {run,count}=northPocket(true,reason);run();assert.equal(count(),0);
  });

test('shared danger and fresh private evidence both override the older approach',()=>{
  const {h,run,pair,edge,count,here,from}=northPocket();
  h.Memory.enclave.survey.edges[edge]=h.Game.time+2;
  h.load('operations.survey').blockEdge(pair[1],h.Memory.enclave,here,from,'BLOCKED_APPROACH');
  run();assert.equal(count(),0);
  run();assert.equal(count(),1);
  assert.equal(pair[0].memory.task,'SCOUT_BACKTRACK');
  assert.equal(pair[1].memory.task,'SCOUT_WAIT_ROUTE');
});

function freightWorld(){
  const [origin,via,trunk,end]=south;
  const w=world(south,[origin,end]),{h,m,home,visit}=w;
  south.slice(1).forEach(visit);
  let searches=0;
  h.context.PathFinder.search=(from,{pos})=>{
    searches++;
    return {incomplete:false,path:[position(17,18,from.roomName),position(22,22,pos.roomName)],cost:2};
  };
  h.Game.rooms[trunk].getTerrain=()=>({get:()=>2});
  h.Game.rooms[via].find(h.constants.FIND_STRUCTURES).push({structureType:'road',pos:position(22,22,via)});
  const hub=position(22,21,origin),target=position(22,21,end);
  const c=h.addWorker(home,'freight');
  Object.assign(c.memory,{role:'remoteHauler',targetRoom:end,travelBlocked:{[origin+'/'+end]:60},freightWait:3});
  const service=h.load('movement.transport');
  const quote=cost=>service.quote(c,m,hub,target,cost);
  return {...w,c,hub,target,quote,service,tiles:()=>searches};
}

test('asymmetric highway freight prices both directions and reuses static trunk geometry only',()=>{
  const {c,quote,tiles,h,m,service,hub}=freightWorld();
  const q=quote({escortRate:0.5,lossProbability:0.1});
  assert.deepEqual(Array.from(q.empty,s=>s.to),south.slice(1,4));
  assert.deepEqual(Array.from(q.loaded,s=>s.to),[south[0]]);
  assert.equal(q.empty[0].road,1);assert.equal(q.empty[1].swamp,1);
  assert.equal(q.congestion,3);assert.equal(q.predicted,50);assert.equal(q.loss,25);
  assert.equal(q.escort,q.ticks/2);assert.equal(q.repair,0.03);
  assert.equal(q.net,50-q.replacement-q.escort-q.repair-25);
  assert.equal(tiles(),4);
  const other=h.addWorker(c.room,'other');
  Object.assign(other.memory,{role:'remoteHauler',targetRoom:south[4],travelBlocked:c.memory.travelBlocked});
  const q2=service.quote(other,m,hub,position(20,25,south[4]));
  assert.ok(q2);assert.equal(q2.congestion,0);assert.equal(tiles(),7); // two outward crossings and one return were shared
  assert.ok(!quote({expires:h.Game.time+q.ticks}));
  c.ticksToLive=q.ticks;assert.ok(!quote());
});

test('live Keeper evidence, a missed crossing, loss of vision and expiring intel invalidate freight',()=>{
  const {h,m,c,quote,service,exits}=freightWorld(),q=quote();
  assert.ok(service.valid(c,m,q,false));
  const info=m.intel[south[2]];
  info.npc=true;assert.ok(!service.valid(c,m,q,false));assert.ok(!quote());delete info.npc;
  c.memory.travelBlocked[south[3]+'/'+south[0]]=100;
  assert.ok(!service.valid(c,m,q,false));assert.equal(quote().loaded.length,3);
  delete c.memory.travelBlocked[south[3]+'/'+south[0]];
  delete h.Game.rooms[south[2]];assert.ok(!service.valid(c,m,q,false));
  info.lastSeen=h.Game.time-499;assert.ok(!quote());info.lastSeen=h.Game.time;
  delete exits[south[1]][3];assert.ok(!quote());
});

test('only recurring supply and remote collection can quote a civilian corridor',()=>{
  const {c,quote,h,target}=freightWorld();
  for(const role of ['scout','defender','keeperHauler','salvageHauler','deposit','powerBank','reliefCarrier']){
    c.memory.role=role;assert.ok(!quote(),role);
  }
  c.memory.role='supply';assert.ok(!quote());
  h.Game.rooms[target.roomName].controller={my:true};
  const q=quote({amount:35});
  assert.equal(q.loaded.length,3);assert.equal(q.empty.length,1);
  assert.equal(q.pickup.roomName,south[0]);assert.equal(q.hub.roomName,target.roomName);
  assert.equal(q.predicted,35);
});

test('failed physical preflight tries a directed detour without blacklisting the reverse',()=>{
  const {h,c,m,service,hub,target}=freightWorld();
  delete c.memory.travelBlocked;
  // Independently observed inner wall. The low operation count alone
  // cannot prove that the crossing is physically blocked.
  const walls=h.Game.rooms[south[3]].find(h.constants.FIND_STRUCTURES);
  for(let y=1;y<=48;y++)walls.push({structureType:'constructedWall',pos:position(1,y,south[3])});
  const normal=h.context.PathFinder.search;
  h.context.PathFinder.search=(from,goal)=>from.roomName===south[0]&&goal.pos.roomName===south[3]
    ? {path:[],incomplete:true,ops:42}:normal(from,goal);
  assert.equal(service.dispatch(c,m,hub,target),false);
  walls.length=0;h.Game.time++;
  assert.equal(service.dispatch(c,m,hub,target),true);
  assert.equal(c.memory.corridor.empty.length,3);
  assert.equal(c.memory.corridor.loaded.length,1);
});

test('exhaustion backs off at the same tile without creating a blocked crossing',()=>{
  const {h,c,m,service,hub,target}=freightWorld();
  delete c.memory.travelBlocked;
  const normal=h.context.PathFinder.search;
  let calls=0;
  h.context.PathFinder.search=()=>{calls++;return {path:[],incomplete:true,ops:h.load('core.config').movementOps.detour};};
  for(let t=0;t<3;t++){assert.equal(service.dispatch(c,m,hub,target),false);h.Game.time++;}
  assert.equal(calls,1);assert.equal(c.memory.travelBlocked,undefined);
  h.context.PathFinder.search=normal;h.Game.time+=h.load('core.config').intervals.trafficRetry;
  assert.equal(service.dispatch(c,m,hub,target),true);assert.equal(c.memory.corridor.empty.length,1);
});

test('an updated receiving point and damaged movement parts invalidate previous costs',()=>{
  const {c,m,service,hub,target}=freightWorld();
  c.body.push({type:'move',hits:100});
  assert.ok(service.dispatch(c,m,hub,target));
  const previous=c.memory.corridor;
  c.body[2].hits=0;
  assert.equal(service.valid(c,m,previous,false),false);
  const changed=position(30,25,hub.roomName);
  assert.ok(service.proceed(c,m,changed,target));
  assert.equal(c.memory.corridor.hub.x,30);
  assert.ok(c.memory.corridor.ticks>previous.ticks);
});

test('changing a road or closing a public rampart reprices an in-flight quote',()=>{
  const {h,m,c,service,hub,target}=freightWorld();
  assert.ok(service.dispatch(c,m,hub,target));
  const first=c.memory.corridor;
  const structures=h.Game.rooms[south[1]].find(h.constants.FIND_STRUCTURES);
  h.Game.time++;assert.ok(service.valid(c,m,first,false));
  structures.splice(0,1,{structureType:'rampart',isPublic:true,pos:position(22,22,south[1])});
  h.Game.time++;assert.equal(service.valid(c,m,first,false),false);
  assert.ok(service.proceed(c,m,hub,target));
  const next=c.memory.corridor;
  assert.equal(next.empty[0].road,0);assert.equal(next.repair,0);
  structures[0].isPublic=false;h.Game.time++;
  assert.equal(service.valid(c,m,next,false),false);
});

test('pickup requires enough ticks to clear fatigue before the loaded return',()=>{
  const {c,m,service,h,hub,target}=freightWorld();
  c.room=h.Game.rooms[target.roomName];c.pos=target;
  c.ticksToLive=10;assert.equal(service.canLoad(c,m,hub),false);
  c.ticksToLive=11;assert.ok(service.canLoad(c,m,hub));
  c.fatigue=2;assert.equal(service.canLoad(c,m,hub),false);
  c.ticksToLive=500;m.intel[hub.roomName].lastSeen=h.Game.time-489;
  assert.equal(service.canLoad(c,m,hub),false);
});

test('a recalled collector clears the home exit before waiting out a Keeper interruption',()=>{
  const {h,c,m,home,hub,target}=freightWorld();
  home.storage={my:true,id:'bank',pos:hub};
  c.pos=position(24,49,home.name);
  const source=m.intel[target.roomName].sources[0];
  c.memory.sourceId=source.id;
  m.colonies[home.name].expansion={remotes:[{room:target.roomName,sourceId:source.id,reason:'ACTIVE'}]};
  const room=h.Game.rooms[target.roomName];
  room.find(h.constants.FIND_DROPPED_RESOURCES).push({amount:50,resourceType:'energy',pos:position(source.x,source.y,target.roomName)});
  m.intel[south[2]].npc=true;
  h.reset();h.context.PathFinder.search=()=>({incomplete:false,path:[position(24,48,home.name)]});
  h.load('operations.roles').run(c,h.Memory.enclave,new Map());
  assert.equal(c.calls[0]?.path?.[0]?.y,48);
  assert.equal(c.calls[0].path[0].roomName,home.name);
});

test('ordinary steps reuse the proof but displacement must be repriced before dispatch',()=>{
  const {h,c,m,hub,target,service,tiles}=freightWorld();
  assert.ok(service.dispatch(c,m,hub,target));
  const q=c.memory.corridor;
  c.pos=position(17,18,c.room.name);h.Game.time++;
  assert.ok(service.proceed(c,m,hub,target));assert.equal(tiles(),4);
  c.pos=position(37,30,c.room.name);h.Game.time++;
  c.ticksToLive=q.ticks+1;
  const normal=h.context.PathFinder.search;
  h.context.PathFinder.search=(from,goal)=>from.x===37?
    {incomplete:false,path:[...Array.from({length:45},()=>position(23,21,from.roomName)),position(22,22,goal.pos.roomName)]}:normal(from,goal);
  assert.equal(service.proceed(c,m,hub,target),false);
  assert.equal(c.memory.corridor,undefined);
  assert.equal(c.memory.task,'WAIT_ROUND_TRIP');
});

test('a loaded carrier with insufficient life for a changed return must salvage locally',()=>{
  const {h,m,home,c,hub,target,service}=freightWorld();
  const {store}=require('./harness');
  home.storage={id:'original',my:true,pos:hub,store:store(0,1000)};
  assert.ok(service.dispatch(c,m,hub,target));
  c.room=h.Game.rooms[target.roomName];c.pos=target;c.store.energy=50;
  c.room.controller={my:true};
  c.room.storage={id:'nearby',my:true,pos:position(21,21,c.room.name),store:store(0,1000)};
  assert.ok(service.canLoad(c,m,hub));
  c.memory.travelBlocked[target.roomName+'/'+home.name]=100;
  c.ticksToLive=12;
  h.Game.time++;h.reset();
  h.context.PathFinder.search=(from,{pos})=>({incomplete:false,path:[position(17,18,from.roomName),position(22,22,pos.roomName)]});
  const held=new Map();h.load('operations.roles').run(c,h.Memory.enclave,held);
  assert.equal(c.memory.recoveryHub,target.roomName);
  assert.equal(c.calls[0]?.action,'transfer');
  assert.equal(c.calls[0]?.target.id,'nearby');
  assert.equal(held.get('nearby'),50);
});

test('a truncated static search below the operation cap cannot establish a closed exit',()=>{
  const {h,c,m,service,hub,target}=freightWorld();
  delete c.memory.travelBlocked;
  // Only a diagonal step off the entry tile remains possible.
  h.Game.rooms[target.roomName].getTerrain=()=>({get:(x,y)=>x===0&&y!==22||x===1&&y!==23?1:0});
  const normal=h.context.PathFinder.search;
  h.context.PathFinder.search=()=>({incomplete:true,path:[position(28,21,c.room.name)],ops:42});
  assert.equal(service.dispatch(c,m,hub,target),false);
  assert.equal(c.memory.travelBlocked,undefined);
  h.context.PathFinder.search=normal;
  h.Game.time+=h.load('core.config').intervals.trafficRetry;
  assert.ok(service.dispatch(c,m,hub,target));
  assert.equal(c.memory.corridor.empty.length,1);
});

test('unsafe pickup denies collection but does not trap a load in the same room',()=>{
  const {c,h,m,service,hub,target}=freightWorld();
  c.room=h.Game.rooms[target.roomName];c.pos=target;
  assert.ok(service.canLoad(c,m,hub));
  m.intel[target.roomName].npc=true;
  assert.equal(service.canLoad(c,m,hub),false);
  c.store.energy=50;
  assert.ok(service.returnable(c,m,hub));
  m.intel[target.roomName].npc=false;m.intel[target.roomName].owner='other';
  assert.equal(service.canLoad(c,m,hub),false);
});

test('engine fatigue excludes MOVE and empty CARRY, including broken propulsion',()=>{
  const {c,quote}=freightWorld();
  const first=quote();
  assert.equal(first.loaded[0].ticks,4);
  assert.equal(first.empty[0].ticks,2);
  c.body.push({type:'move',hits:0},{type:'carry',hits:0});
  const damaged=quote();
  assert.equal(damaged.loaded[0].ticks,4);
  assert.equal(damaged.empty[0].ticks,2);
});

test('danger in the current transit room invalidates both new and cached dispatch',()=>{
  const {c,h,m,service,hub,target}=freightWorld();
  c.room=h.Game.rooms[south[1]];c.pos=position(22,22,c.room.name);
  assert.ok(service.dispatch(c,m,hub,target));
  m.intel[c.room.name].npc=true;
  assert.equal(service.valid(c,m,c.memory.corridor,false),false);
  assert.equal(service.dispatch(c,m,hub,target),false);
  c.store.energy=50;
  assert.ok(service.returnable(c,m,hub));
});

test('an empty hauler crosses swamp without cargo fatigue and prices the full loaded trip',()=>{
  const {c,h,quote}=freightWorld();
  c.body=['carry','carry','move'].map(type=>({type,hits:100}));
  h.Game.rooms[south[0]].getTerrain=()=>({get:()=>2});
  const q=quote();
  assert.equal(q.empty[1].swamp,1);
  assert.equal(q.empty[1].ticks,2);
  assert.equal(q.loaded[0].swamp,1);
  assert.equal(q.loaded[0].ticks,12);
});

test('only a leased scout can target an unseen intersection and terrain alone never earns a visit',()=>{
  const {h,m,home,visit}=world(corner.slice(0,3)),end=corner[2];
  visit(corner[1]);
  const c=h.addWorker(home,'ring');
  c.memory.role='scout';
  h.load('operations.scout').run(c,m);
  assert.equal(c.memory.targetRoom,end);
  assert.equal(c.calls.at(-1).path[0].roomName,corner[1]);
  const routes=h.load('territory.routes');
  assert.equal(routes.destination(end,m),false);
  assert.equal(h.load('movement.remote').route(home.name,end,m,home.name,false),null);
  const report=h.load('reporting.survey').report();
  assert.equal(report.interior.total,81);
  assert.equal(report.perimeter.total,40);
  assert.equal(report.perimeter.unseen,39);
  assert.equal(report.perimeter.rooms.find(r=>r.name===end).reason,'LEASED');
  assert.equal(m.intel[end],undefined);
  h.Game.time++;visit(end);
  const second=h.load('reporting.survey').report();
  assert.equal(second.perimeter.unseen,38);
  assert.equal(second.interior.seen,1);
});

test('coverage separates closed exits, unsafe rooms and CPU waits from age',()=>{
  const {h,m,visit}=world(south);
  h.Game.time=5000;
  visit(south[1]);m.intel[south[1]].unsafeUntil=5100;
  h.Game.map.getRoomStatus=n=>({status:n===south[4]?'closed':'normal'});
  const read=()=>h.load('reporting.survey').report();
  const report=read();
  assert.equal(report.perimeter.rooms.find(r=>r.name===south[1]).retryAt,5100);
  assert.equal(report.rooms.find(r=>r.name===south[4]).reason,'CLOSED');
  assert.equal(report.perimeter.rooms.find(r=>r.name===south[2]).reason,'NO_SAFE_ROUTE');
  assert.equal(report.perimeter.rooms.find(r=>r.name==='E40S10').reason,'NO_EXITS');
  h.Game.time=5100;h.Game.cpu.bucket=0;
  assert.equal(read().perimeter.rooms.find(r=>r.name===south[2]).reason,'DEFERRED_CPU');
});
