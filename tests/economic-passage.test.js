'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {world}=require('./defense-fixture');
const {position}=require('./harness');

function scenario(){
  const w=world(),{h,home,remote}=w;
  const name=remote.room.name,origin=position(0,3,home.room.name);
  const goal={home:home.room.name,room:name,x:8,y:3,range:1,id:'source',kind:'mine'};
  home.room.storage.pos=origin;
  const objects=remote.objects[h.constants.FIND_STRUCTURES],terrain=new Set();
  // A small eight-way weighted oracle. The home boundary is the left end
  // of the fixture; callbacks still see each real fixture room.
  function install(){
    h.context.PathFinder.search=(from,goal,opts)=>{
      opts.roomCallback(home.room.name);
      const grid=opts.roomCallback(name),queue=[[0,from.x,from.y,[]]],seen=new Set();
      while(queue.length){
        queue.sort((a,b)=>a[0]-b[0]);const [cost,x,y,path]=queue.shift(),key=x+','+y;
        if(seen.has(key))continue;seen.add(key);
        if(Math.max(Math.abs(x-goal.pos.x),Math.abs(y-goal.pos.y))<=goal.range)return {path,cost,incomplete:false,ops:seen.size};
        for(let nx=x-1;nx<=x+1;nx++)for(let ny=y-1;ny<=y+1;ny++){
          const k=nx+','+ny;if(nx<0||nx>8||ny<0||ny>6||seen.has(k)||terrain.has(k)||grid===false||grid.get(nx,ny)===255)continue;
          queue.push([cost+(grid.get(nx,ny)||1),nx,ny,[...path,position(nx,ny,name)]]);
        }
      }
      return {incomplete:true,path:[],cost:0,ops:seen.size};
    };
    h.Game.getObjectById=id=>objects.find(s=>s.id===id);
  }
  function wall(x,y,hits=5000){
    const s={id:x+','+y,structureType:'constructedWall',pos:position(x,y,name),hits,hitsMax:0};
    objects.push(s);return s;
  }
  function line(x){return Array.from({length:7},(_,y)=>wall(x,y,y===3?100:10000));}
  install();w.observe();
  h.Memory.enclave.colonies[goal.home].budget={stored:80000,reserveFloor:1000,engineerWork:0};
  const plan=()=>h.load('operations.passage').plan(h.Memory.enclave,goal,origin,250);
  return {...w,name,origin,goal,objects,terrain,wall,line,plan,install};
}
test('an existing entrance or an occupied corridor needs no demolition',()=>{
  const w=scenario();w.line(4);w.objects.splice(0,1);
  w.remote.objects[w.h.constants.FIND_CREEPS]=[{pos:position(4,0,w.name)}];
  assert.equal(w.plan().reason,'OPEN');
});
test('a cheap wall into a terrain pocket loses to a complete return route',()=>{
  const w=scenario();const walls=w.line(4);walls[0].hits=1;
  for(const [x,y] of [[5,0],[5,1],[4,1]])w.terrain.add(x+','+y);
  assert.equal(w.plan().wall.id,'4,3');
});
test('indestructible terrain, protected walls, stale intel and exhausted searches fail closed',()=>{
  const w=scenario();const walls=w.line(4);
  for(const wall of walls)delete wall.hits;
  assert.equal(w.plan().reason,'NO_PASSAGE');
  walls[3].hits=100;walls[3].effects=[{}];assert.equal(w.plan().reason,'NO_PASSAGE');
  walls[3].effects=[];w.h.Memory.enclave.colonies[w.name]={perimeter:{tiles:[{x:4,y:3}]}};
  assert.equal(w.plan().reason,'NO_PASSAGE');
  w.h.Memory.enclave.intel[w.name].lastSeen--;assert.equal(w.plan().reason,'DEFERRED');
  w.observe();w.h.context.PathFinder.search=()=>({incomplete:true,path:[],ops:30000});assert.equal(w.plan().reason,'DEFERRED');
});
test('serialized shared job opens only the two blocking layers and stops before another dismantle',()=>{
  const w=scenario(),{h,goal,objects}=w;w.line(3);w.line(4);
  const module=()=>h.load('operations.passage'),m=()=>h.Memory.enclave;
  module().propose(m(),goal);module().propose(m(),{...goal,kind:'claim',id:'controller'});
  const worker=h.addWorker(w.remote.room,'crew');worker.memory.home=goal.home;worker.memory.role='passageWorker';
  const hits=[];
  function act(){
    const c=h.Game.creeps.crew;c.pos={...position(2,3,w.name),isNearTo:()=>true};
    c.dismantle=wall=>{hits.push(wall.id);objects.splice(objects.indexOf(wall),1);return 0;};
    w.observe();module().update(m());
  }
  m().passage.worker='crew';act();assert.deepEqual(hits,['3,3']);
  h.reset();w.install();h.Game.time++;act();assert.deepEqual(hits,['3,3','4,3']);
  const edge=goal.home+'/'+goal.room, unrelated='W8N4/W8N5';
  m().survey={edges:{[edge]:999,[unrelated]:999},leases:{},loops:0,campaignAfter:0};
  // A physical failure is private. An unidentified shared warning on
  // the same edge must survive the opening, even on first registry use.
  const scout=h.addWorker(w.home.room,'scout');
  scout.memory.role='scout';scout.memory.scoutBlockedExits={[edge]:999,[unrelated]:999};
  const survey=h.load('operations.survey'), cached=survey.schedule(m());
  worker.memory.surveyRetries=[{from:goal.home,to:goal.room,until:999},{from:'W8N4',to:'W8N5',until:999}];
  h.Game.time++;act();assert.equal(m().passage,undefined);
  assert.equal(scout.memory.scoutBlockedExits[edge],undefined);
  assert.equal(scout.memory.scoutBlockedExits[unrelated],999);
  assert.equal(m().survey.edges[edge],999);assert.equal(m().survey.edges[unrelated],999);
  assert.equal(worker.memory.surveyRetries.length,1);assert.notEqual(survey.schedule(m()),cached);
  assert.equal(m().lastPassage.opened,2);assert.equal(m().lastPassage.objectives.length,2);
  assert.equal(objects.length,12);assert(objects.every(s=>s.hits===10000));
});
test('neutral wall survey distinguishes a blocked controller and exit from natural isolation',()=>{
  const {h,remote,home,observe,reset}=world(),room=remote.room,name=room.name;
  const intel=()=>h.Memory.enclave.intel[name];
  h.Game.map.describeExits=n=>n===name?{7:home.room.name,3:'W3N1'}:{3:name};
  room.getTerrain=()=>({get:(_x,y)=>y===25?0:1});
  room.controller.pos=position(45,24,name);
  remote.objects[h.constants.FIND_EXIT]=[position(0,25,name),position(49,25,name)];
  const wall={id:'barrier',structureType:'constructedWall',hits:500,hitsMax:10000,pos:position(25,25,name)};
  remote.objects[h.constants.FIND_STRUCTURES]=[wall];
  observe();
  assert.deepEqual(Array.from(intel().wallAccess.blocked,g=>g.id),['controller/'+name,'exit/'+name+'/W3N1']);
  reset();assert.equal(intel().wallAccess.walls[0].x,25);
  room.getTerrain=()=>({get:(x,y)=>y===25&&x!==35?0:1});
  h.Game.time+=101;observe();assert.equal(intel().wallAccess.blocked.length,0);
  remote.objects[h.constants.FIND_STRUCTURES]=[];observe();assert.equal(intel().wallAccess,undefined);
});

test('an unseen campaign transit room keeps the walls recorded by the scout',()=>{
  const w=scenario(),{h,home,name}=w;
  h.Memory.enclave.intel[name].wallAccess={home:home.room.name,signature:'wall',tick:1,walls:[{x:4,y:3}],blocked:[]};
  h.reset();
  delete h.Game.rooms[name];
  h.context.PathFinder.search=(from,to,options)=>{
    const grid=options.roomCallback(name);
    assert.notEqual(grid,false);
    return {path:[],incomplete:grid.get(4,3)===255};
  };
  const target=position(8,3,name);
  assert.equal(h.load('operations.corridor').search(w.origin,target,1,h.Memory.enclave,home.room.name,name),null);
});

test('a funded access opening can span worker lifetimes within its initial budget',()=>{
  const w=scenario(),{h,home}=w, goal={...w.goal,kind:'access'};
  for(const wall of w.line(4))wall.hits=2000000;
  const m=h.Memory.enclave,passage=h.load('operations.passage');
  passage.propose(m,goal);
  assert.ok(m.passage,'fund a specific wall even when it needs multiple workers');
  assert.ok(m.passage.energyBudget>=4500 && m.passage.energyBudget<=7500);
  const colony=h.load('colony.snapshot').create(home.room);
  m.passage.spent=750;
  assert.equal(passage.request(colony,m)?.role,'passageWorker');
  m.passage.spent=m.passage.energyBudget;
  assert.equal(passage.request(colony,m),null);
});

test('an unfunded wall estimate survives a reset and exhausted funds cannot be recommitted',()=>{
  const w=scenario(),{h,home,name}=w, goal={...w.goal,kind:'access'};
  for(const wall of w.line(4))wall.hits=2000000;
  h.Memory.enclave.intel[name].wallAccess={tick:1,signature:'barrier',home:goal.home,walls:[{x:4,y:3}],blocked:[goal]};
  home.room.storage.store.energy=4000;
  h.load('operations.passage').propose(h.Memory.enclave,goal);
  assert.equal(h.Memory.enclave.passage,undefined);
  h.reset();w.install();
  const m=h.Memory.enclave,passage=h.load('operations.passage');
  const estimate=m.intel[name].wallAccess.plan;
  assert.equal(estimate.reason,'WAIT_FUNDS');
  assert.ok(estimate.wall);
  assert.ok(estimate.energyBudget>750);
  home.room.storage.store.energy=80000;
  passage.propose(m,goal);
  assert.equal(m.passage.wall,estimate.wall);
  m.passage.spent=m.passage.energyBudget;
  passage.update(m);
  assert.equal(m.passage,undefined);
  assert.equal(m.intel[name].wallAccess.plan.reason,'BUDGET_EXHAUSTED');
  passage.propose(m,goal);
  assert.equal(m.passage,undefined);
});

test('a passage worker can approach a surveyed wall after the scout leaves, subject to current safety',()=>{
  const w=scenario(),{h,home,name}=w, goal={...w.goal,kind:'access'};
  w.line(4);
  const m=h.Memory.enclave,passage=h.load('operations.passage');
  passage.propose(m,goal);
  const worker=h.addWorker(home.room,'opener',0);
  worker.memory.role='passageWorker';
  m.passage.worker=worker.name;
  delete h.Game.rooms[name];
  h.context.PathFinder.search=(from,target,options)=>{
    assert.notEqual(options.roomCallback(name),false);
    assert.equal(target.pos.roomName,name);
    return {incomplete:false,path:[position(3,3,name)]};
  };
  passage.update(m);
  assert.equal(worker.calls.at(-1).path.at(-1).roomName,name);
  worker.calls=[];
  m.intel[name].unsafeUntil=h.Game.time+50;
  passage.update(m);
  assert.equal(m.passage.reason,'DEFERRED');
  assert.equal(worker.calls.length,0);
});

test('an access project keeps its verified opening across replacements and stops for a newly open route',()=>{
  const w=scenario(),{h,home}=w, goal={...w.goal,kind:'access'};
  const walls=w.line(4);
  const passage=h.load('operations.passage');
  passage.propose(h.Memory.enclave,goal);
  assert.equal(h.Memory.enclave.passage.wall,walls[3].id);
  h.reset();w.install();
  const m=h.Memory.enclave, saved=m.passage.walls;
  const plan=()=>h.load('operations.passage').plan(m,goal,home.room.storage.pos,250,saved);
  walls[3].hits=5000;
  walls[2].hits=1;
  assert.equal(plan().wall.id,walls[3].id);
  w.objects.splice(w.objects.indexOf(walls[2]),1);
  assert.equal(plan().reason,'OPEN');
});

test('a sealed controller avoids an exhausted sector search but an open neighbor cancels demolition',()=>{
  const w=scenario(),{h,home,remote,name,objects}=w;
  const g={...w.goal,kind:'access',x:5,y:3,id:'controller/'+name};
  remote.controller.pos=position(5,3,name);
  remote.room.getTerrain=()=>({get:(x,y)=>x>=5 && x<=6 && y>=2 && y<=4 ? 1 : 0});
  const walls=[w.wall(4,2),w.wall(4,3),w.wall(4,4)];
  const worker=h.addWorker(remote.room,'crew');
  Object.assign(worker.memory,{home:g.home,role:'passageWorker'});
  worker.pos=position(3,3,name);
  worker.pos.isNearTo=target=>worker.pos.inRangeTo(target,1);
  const hits=[];
  worker.dismantle=s=>hits.push(s.id);
  const m=h.Memory.enclave,passage=h.load('operations.passage');
  m.passage={goal:g,started:1,worker:'crew',wall:walls[1].id,walls:[walls[1].id],expected:100,spent:750,opened:0};
  let searches=0;
  h.context.PathFinder.search=(start,target,opts)=>{
    searches++;
    const grid=opts.roomCallback(name);
    if(target.pos.x===4)return {path:[],cost:3,ops:3,incomplete:false};
    const path=walls.find(s=>grid.get(s.pos.x,s.pos.y)!==255);
    return path?{path:[path.pos],cost:4,ops:4,incomplete:false}:{path:[],cost:0,ops:30000,incomplete:true};
  };
  const act=()=>{h.Game.time++;w.observe();passage.update(m);};
  act();act();act();
  assert.deepEqual(hits,['4,3','4,3','4,3']);
  assert.ok(searches<=2);
  home.room.storage.store.energy=0;act();
  assert.equal(hits.length,3);
  home.room.storage.store.energy=80000;
  walls[1].effects=[{}];act();assert.equal(hits.length,3);
  walls[1].effects=[];
  objects.splice(objects.indexOf(walls[0]),1);act();
  assert.equal(hits.length,3);
  assert.equal(m.lastPassage.reason,'OPEN');
});

test('exhausted access searches back off across resets and accept a newly opened route at retry',()=>{
  const w=scenario(),{h,home}=w, goal={...w.goal,kind:'access'};
  const walls=w.line(4),start=h.Game.time;
  h.load('operations.passage').propose(h.Memory.enclave,goal);
  const worker=h.addWorker(home.room,'opener',0);
  worker.memory.role='passageWorker';worker.pos.isNearTo=()=>false;
  h.Memory.enclave.passage.worker=worker.name;
  let searches=0;
  const interval=h.load('core.config').intervals.passage;
  for(let t=0;t<interval;t++){
    h.Game.time=start+t;
    if(t===2){h.reset();w.install();}
    w.observe();
    h.context.PathFinder.search=()=>{searches++;return {incomplete:true,path:[],ops:30000,cost:0};};
    h.load('operations.passage').update(h.Memory.enclave);
    assert.equal(h.Memory.enclave.passage.reason,'DEFERRED');
    assert.equal(worker.calls.length,0);
    h.persistMemory();
  }
  assert.equal(searches,1);
  h.Game.time=start+interval;
  w.install();w.observe();
  w.objects.splice(w.objects.indexOf(walls[1]),1);
  h.load('operations.passage').update(h.Memory.enclave);
  assert.equal(h.Memory.enclave.passage,undefined);
  assert.equal(h.Memory.enclave.lastPassage.reason,'OPEN');
  assert.equal(worker.calls.length,0);
});

test('ownership cancels an access attempt even during retry delay',()=>{
  const w=scenario(),{h,remote}=w, goal={...w.goal,kind:'access'};
  w.line(4);
  const p=h.load('operations.passage'),m=h.Memory.enclave;
  p.propose(m,goal);
  h.context.PathFinder.search=()=>({incomplete:true,path:[],ops:30000,cost:0});
  p.update(m);
  assert.equal(m.passage.reason,'DEFERRED');
  remote.controller.owner={username:'other'};
  h.Game.time++;
  h.context.PathFinder.search=()=>assert.fail('no search in an owned room');
  p.update(m);
  assert.equal(m.passage,undefined);
});

test('a missing target wall breaks the retry delay and requires fresh route proof',()=>{
  const w=scenario(),{h}=w, goal={...w.goal,kind:'access'};
  const walls=w.line(4),p=h.load('operations.passage'),m=h.Memory.enclave;
  p.propose(m,goal);
  assert.equal(m.passage.wall,walls[3].id);
  h.context.PathFinder.search=()=>({incomplete:true,path:[],ops:30000,cost:0});
  p.update(m);
  assert.equal(m.passage.reason,'DEFERRED');
  w.objects.splice(w.objects.indexOf(walls[3]),1);
  h.Game.time++;w.install();w.observe();
  p.update(m);
  assert.equal(m.passage,undefined);
  assert.equal(m.lastPassage.reason,'OPEN');
});

test('replacing a surveyed wall invalidates a failed access proof even at the same wall count',()=>{
  const w=scenario(),{h,name}=w,goal={...w.goal,kind:'access'};
  const walls=w.line(4),p=h.load('operations.passage'),m=h.Memory.enclave;
  w.observe();
  p.propose(m,goal);
  const original=m.intel[name].wallAccess;
  assert.equal(m.passage.wall,walls[3].id);
  h.context.PathFinder.search=()=>({incomplete:true,path:[],ops:30000,cost:0});
  p.update(m);
  assert.equal(m.passage.reason,'DEFERRED');
  w.objects.splice(w.objects.indexOf(walls[1]),1);
  w.wall(2,6);
  h.Game.time++;w.install();w.observe();
  const changed=m.intel[name].wallAccess;
  assert.equal(changed.walls.length,original.walls.length);
  assert.notEqual(changed.signature,original.signature);
  p.update(m);
  assert.equal(m.passage,undefined);
  assert.equal(m.lastPassage.reason,'OPEN');
});
