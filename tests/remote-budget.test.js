'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness,position,store}=require('./harness');
function world(twoSources=false) {
 const h=harness(),home=h.addRoom('E23S47',{level:5}),a=h.addRoom('E24S47'),b=h.addRoom('E22S47');
 for(const away of [a,b]){if(!twoSources)away.objects[h.constants.FIND_SOURCES].splice(1);delete h.Game.spawns[away.spawn.name];away.controller.my=false;delete away.controller.owner;away.objects[h.constants.FIND_STRUCTURES]=[];}
 home.room.energyAvailable=home.room.energyCapacityAvailable=1800;
 home.room.storage={id:'bank',my:true,structureType:'storage',pos:position(24,24,home.room.name),store:store(220000,1000000)};
 home.objects[h.constants.FIND_STRUCTURES].push(home.room.storage);
 h.Game.map.describeExits=name=>name===home.room.name?{3:a.room.name,7:b.room.name}:{3:home.room.name};
 h.context.PathFinder.search=()=>({incomplete:false,cost:25,path:[{}]});
 const mem=h.load('core.memory').initialize();for(const x of [home,a,b])h.load('territory.intel').observe(x.room,mem);
 const record=mem.colonies[home.room.name]={level:5,reason:'TEST',budget:{remoteTarget:2,reserveFloor:18000}};
 const colony=()=>h.load('colony.snapshot').create(home.room);
 const role=(name,type,op,room=home.room)=>{const c=h.addWorker(room,name);c.memory.role=type;c.memory.home=home.room.name;c.memory.targetRoom=op.room;c.memory.sourceId=op.sourceId;return c;};
 const update=t=>{h.context.PathFinder.search=()=>({incomplete:false,cost:25,path:[{}]});h.Game.time=t;for(const x of [home,a,b])h.load('territory.intel').observe(x.room,h.Memory.enclave);h.load('operations.remote').update(colony(),h.Memory.enclave,h.Memory.enclave.colonies[home.room.name]);};
 return {h,home,a,b,mem,record,colony,role,update};
}
// Multi-route tests start the second survey after the first startup has been paid.
// Model accepted bodies during the 1,000-tick gap omitted by these arbitration fixtures.
function finishStartup(h,record){
 const op=record.expansion.remote,bodies=h.load('economy.remotecrew'),invest=h.load('economy.investment');
 for(const [role,body] of [['remoteMiner',bodies.miner],['reserver',bodies.reserver],['remoteHauler',bodies.hauler(op.carry)]]){
   if(!record.investment)break;
   invest.spawned(record,op,{role,body},role,bodies.price(body));
 }
 assert.equal(record.investment,undefined);
}
test('remote fleet grows one room at a time, obeys reserve gates and survives legacy migration',()=>{
 const {h,home,record,update}=world();update(19);assert.equal(record.expansion.remotes.length,1);
 const first=record.expansion.remote;update(44);assert.equal(record.expansion.remotes.length,1);
 // A legacy singleton must migrate without losing delivered energy or duplicating its source.
 finishStartup(h,record);first.delivered=12345;delete record.expansion.remotes;h.reset();
 home.room.storage.store.energy=19999;update(1019);let state=h.Memory.enclave.colonies[home.room.name].expansion;
 assert.equal(state.remotes.length,1);assert.equal(state.remote.delivered,12345);
 home.room.storage.store.energy=220000;update(1044);assert.equal(state.remotes.length,2);
 assert.notEqual(state.remotes[0].room,state.remotes[1].room);assert.equal(state.remote,state.remotes[0]);
});
test('multiple operations attribute deliveries exactly once and route roles by their assigned source',()=>{
 const {h,home,record,colony,role,update}=world();update(19);finishStartup(h,record);update(1019);
 const [one,two]=record.expansion.remotes,ha=role('ha','remoteHauler',one),hb=role('hb','remoteHauler',two);
 update(1020);home.room.getEventLog=()=>[{event:12,objectId:ha.id,data:{targetId:'bank',resourceType:'energy',amount:50}},
 {event:12,objectId:hb.id,data:{targetId:'bank',resourceType:'energy',amount:75}}];
 update(1021);update(1021);assert.equal(one.delivered,50);assert.equal(two.delivered,75);
 const remoteRoom=h.Game.rooms[two.room],miner=role('miner','remoteMiner',two,remoteRoom);miner.pos=position(21,20,two.room);
 h.reset();h.load('operations.roles').run(miner,h.Memory.enclave,new Map());assert.equal(miner.calls[0].action,'harvest');assert.equal(miner.calls[0].target.id,two.sourceId);
});
test('established remote replacements continue through barrier and link construction',()=>{
 const {h,home,mem,record,colony,role,update}=world();update(19);const op=record.expansion.remote;
 const scout=h.addWorker(home.room,'scout');scout.memory.role='scout';
 op.delivered=1000;record.layout={version:1,buildings:[{type:'constructedWall',x:10,y:10},{type:'link',x:20,y:20}]};
 const req=h.load('operations.remote').request(colony(),mem,record);assert.equal(req.role,'remoteHauler');assert.equal(req.targetRoom,op.room);
 record.layout.buildings.push({type:'tower',x:21,y:21});assert.equal(h.load('operations.remote').request(colony(),mem,record),null);
});
test('surplus operations retire after hysteresis, bring cargo home and receive no replacement',()=>{
 const {h,home,record,colony,role,update}=world();update(19);finishStartup(h,record);update(1019);
 const [one,two]=record.expansion.remotes;one.netIncome=6;two.netIncome=2;
 const c=role('returner','remoteHauler',two,h.Game.rooms[two.room]);c.store.energy=25;
 record.budget.remoteTarget=1;update(1044);assert.equal(two.retiring,undefined);update(2019);assert.equal(two.retiring,true);
 // At home a retiring collector deposits its cargo and stays retired after reset.
 c.room=home.room;c.pos=position(25,24,home.room.name);h.reset();h.load('operations.roles').run(c,h.Memory.enclave,new Map());
 assert.equal(c.calls[0].action,'transfer');assert.equal(c.calls[0].target.id,'bank');assert.equal(c.memory.task,'REMOTE_RETREAT');
});
test('remote budget uses delivered rates and includes replacement and reservation costs',()=>{
 const h=harness(),net=h.load('economy.budget').remoteNet,op={travel:25,carry:12};
 const estimate=net(op);assert.ok(estimate>5&&estimate<10);
 op.deliverySample={rate:7};assert.ok(net(op)<estimate);assert.ok(net(op)<7);
 op.deliverySample.rate=0;assert.ok(net(op)<0);
});

test('remote capacity failures remain visible between survey ticks',()=>{
 const {h,record,update}=world();update(19);finishStartup(h,record);h.Game.map.describeExits=()=>({3:record.expansion.remote.room});
 update(1019);const reason=record.expansion.capacityReason;assert.equal(reason,'WAIT_SAFE_ADJACENT_INTEL');
 update(1020);assert.equal(record.expansion.capacityReason,reason);
});
test('an unmet remote budget prioritizes an old adjacent survey over the wider block',()=>{
 const {h,home,mem,record,update}=world();update(19);const active=record.expansion.remote.room;
 const next=Object.values(h.Game.map.describeExits(home.room.name)).find(n=>n!==active);
 h.Game.time=1000;mem.intel[next].lastSeen=1;
 // Make all block routes available so the general survey has many older unknown choices.
 h.Game.map.findRoute=(from,to)=>[{room:to,exit:3}];
 const scout=h.addWorker(home.room,'scout');scout.memory.role='scout';
 h.load('operations.scout').run(scout,mem);assert.equal(scout.memory.targetRoom,next);
});

test('profitable longer adjacent routes can fund defenses without bypassing safety or spawn capacity',()=>{
 const w=world();w.h.load('movement.remote').distance=()=>120;w.update(19);
 assert.equal(w.record.expansion.remotes.length,1);assert.equal(w.record.expansion.remote.travel,120);
 assert.ok(w.record.expansion.remote.netIncome>=2);
});
test('remote expansion rejects an uneconomic route with an explicit income estimate',()=>{
 const w=world();w.h.load('movement.remote').distance=()=>190;w.update(19);
 assert.equal(w.record.expansion.remotes.length,0);assert.equal(w.record.expansion.capacityReason,'UNPROFITABLE_REMOTE');assert.ok(w.record.expansion.candidate.netIncome<2);
});
test('remote admission preserves spawn headroom for the home colony',()=>{
 const w=world();w.h.load('movement.remote').distance=()=>120;
 for(let i=0;i<12;i++){const c=w.h.addWorker(w.home.room,`home${i}`);c.body=Array.from({length:25},()=>({type:'move',hits:100}));}
 w.update(19);assert.equal(w.record.expansion.remotes.length,0);assert.equal(w.record.expansion.capacityReason,'SPAWN_CAPACITY');
});

test('an established remote pauses when a longer replacement route becomes uneconomic',()=>{
 const w=world();w.update(19);const op=w.record.expansion.remote;
 w.h.load('movement.remote').distance=()=>190;w.update(119);
 assert.equal(op.routeValid,false);assert.equal(op.reason,'NO_ECONOMIC_ROUTE');
});

function reservationWorld(){
 const w=world();w.update(19);finishStartup(w.h,w.record);w.update(1019);
 const scout=w.h.addWorker(w.home.room,'scout');scout.memory.role='scout';
 for(const [i,op] of w.record.expansion.remotes.entries()){
  op.reserve=true;op.carry=52;op.delivered=100;
  w.role(`miner${i}`,'remoteMiner',op);const haul=w.role(`hauler${i}`,'remoteHauler',op);
  haul.body=Array.from({length:12},()=>({type:'carry',hits:100}));
 }
 const request=()=>w.h.load('operations.remote').request(w.colony(),w.h.Memory.enclave,w.h.Memory.enclave.colonies[w.home.room.name]);
 return {...w,request};
}
test('an unreserved established remote gets its reserver before filling the reserved-output hauling fleet',()=>{
 const w=reservationWorld(),[first,second]=w.record.expansion.remotes;
 w.mem.intel[first.room].reservation='test';w.mem.intel[first.room].reservationUntil=w.h.Game.time+3000;
 assert.equal(w.request().role,'reserver');assert.equal(w.request().targetRoom,second.room);
 w.h.reset();assert.equal(w.request().targetRoom,second.room);
});
test('reservation surplus defers replacement while an expiring buffer requests one without duplicating pending crews',()=>{
 const w=reservationWorld(),op=w.record.expansion.remotes[0];w.record.expansion.remotes=[op];
 const info=w.mem.intel[op.room];info.reservation='test';info.reservationUntil=w.h.Game.time+3000;
 assert.equal(w.request().role,'remoteHauler');
 op.carry=12;assert.equal(w.request(),null);
 info.reservationUntil=w.h.Game.time+100;assert.equal(w.request().role,'reserver');
 const c=w.role('pending','reserver',op);c.spawning=true;assert.equal(w.request(),null);
});
test('missing remote transport or miner recovery precedes optional reservation elsewhere',()=>{
 const w=reservationWorld(),[one,two]=w.record.expansion.remotes;
 delete w.h.Game.creeps.hauler1;assert.equal(w.request().role,'remoteHauler');assert.equal(w.request().targetRoom,two.room);
 const c=w.role('newHauler','remoteHauler',two);c.body=[{type:'carry',hits:100}];delete w.h.Game.creeps.miner1;
 assert.equal(w.request().role,'remoteMiner');assert.equal(w.request().targetRoom,two.room);
});

test('rank all eligible sources before admitting the most profitable route',()=>{
 const w=world(true);
 w.h.load('movement.remote').distance=(_,p)=>p.roomName===w.b.room.name ? 90 : p.x===35 ? null : 20;
 w.update(19);
 const state=w.record.expansion;
 assert.equal(state.remote.room,w.a.room.name);
 assert.equal(state.ranking.length,4);
 assert.equal(state.ranking[0].sourceId,state.remote.sourceId);
 assert.ok(state.ranking[0].netIncome>state.ranking[1].netIncome);
 assert.ok(state.ranking.some(c=>c.travel===null && c.reason==='NO_ECONOMIC_ROUTE'));
});
test('a shared reservation makes the second source preferable and both crews stay independent',()=>{
 const w=world(true);w.update(19);finishStartup(w.h,w.record);w.update(1019);
 const [one,two]=w.record.expansion.remotes;
 assert.equal(one.room,two.room);assert.notEqual(one.sourceId,two.sourceId);
 assert.equal(w.record.expansion.candidate.costs.reservation,0);
 const haul=w.role('haul','remoteHauler',one);w.role('miner','remoteMiner',one);
 w.role('reserve','reserver',one);w.h.addWorker(w.home.room,'scout').memory.role='scout';
 const request=w.h.load('operations.remote').request(w.colony(),w.mem,w.record);
 assert.equal(request.sourceId,two.sourceId);assert.equal(request.role,'remoteHauler');
 w.update(1020);w.home.room.getEventLog=()=>[{event:12,objectId:haul.id,data:{targetId:'bank',resourceType:'energy',amount:75}}];
 w.update(1021);assert.equal(one.delivered,75);assert.equal(two.delivered,0);
});
test('equal scores sort stably across reset and a foreign sponsor owns its remote room',()=>{
 const run=reset=>{
  const w=world(true);
  w.h.addRoom('E23S46');
  w.mem.colonies.E23S46={expansion:{remote:{room:w.b.room.name,sourceId:'existing'}}};
  if(reset) {w.a.objects[w.h.constants.FIND_SOURCES].reverse();w.h.reset();}
  w.update(19);
  const state=w.h.Memory.enclave.colonies[w.home.room.name].expansion;
  assert.equal(state.remote.room,w.a.room.name);
  return state.remote.sourceId;
 };
 assert.equal(run(true),run(false));
});
test('an incomplete CPU-limited survey resumes without admitting a partial winner',()=>{
 const w=world(true);
 const runtime=w.h.load('core.runtime');
 let paths=0;
 w.h.load('movement.remote').distance=(_,p)=>{paths++;return p.roomName===w.a.room.name ? 20 : 80;};
 runtime.optionalWorkAllowed=()=>paths<1;
 w.update(19);
 assert.equal(w.record.expansion.remotes.length,0);
 assert.equal(w.record.expansion.capacityReason,'DEFERRED_CPU');
 runtime.optionalWorkAllowed=()=>true;
 w.update(44);
 assert.equal(paths,4);
 assert.equal(w.record.expansion.remote.room,w.a.room.name);
});
test('the scout is asked to refresh missing intel and unreserved income uses neutral capacity',()=>{
 const w=world();w.home.room.energyCapacityAvailable=1000;
 w.h.Game.time=19; delete w.mem.intel[w.b.room.name];
 w.h.load('operations.remote').update(w.colony(),w.mem,w.record);
 assert.deepEqual(Array.from(w.record.expansion.resurvey),[w.b.room.name]);
 assert.equal(w.record.expansion.remote.grossIncome,5);
 assert.equal(w.record.expansion.candidate.costs.reservation,0);
});
test('a room reserver keeps working when its original source retires',()=>{
 const w=world(true);w.update(19);finishStartup(w.h,w.record);w.update(1019);
 const [one,two]=w.record.expansion.remotes;
 one.retiring=true;one.reason='RETIRING_SURPLUS';
 const c=w.role('keeper','reserver',one,w.h.Game.rooms[two.room]);
 w.h.load('operations.roles').run(c,w.mem,new Map());
 assert.equal(c.calls[0].action,'reserveController');
});

test('sustained mine backlog adds transport before a new route and keeps the increment across survey',()=>{
 const w=world();w.update(19);const op=w.record.expansion.remote, remote=w.h.Game.rooms[op.room];
 const source=remote.find(w.h.constants.FIND_SOURCES)[0];
 const miner=w.role('miner','remoteMiner',op,remote);miner.pos=source.pos;
 const haul=w.role('haul','remoteHauler',op);haul.body=Array.from({length:op.carry},()=>({type:'carry',hits:100}));
 (op.room===w.a.room.name?w.a:w.b).objects[w.h.constants.FIND_DROPPED_RESOURCES]=[{resourceType:'energy',amount:800,pos:source.pos}];
 Object.assign(w.record.budget,{pressure:'grow',pressureSince:20});
 w.update(20);w.update(1019);assert.equal(w.record.expansion.capacityReason,'IMPROVE_HAULING');
 assert.equal(w.record.expansion.remotes.length,1);assert.equal(op.extraCarry,2);
 const carry=op.carry;w.update(1120);assert.equal(op.carry,carry);
});

test('short demand spikes wait, sustained deficits reserve startup energy, and home attack freezes resizing',()=>{
 const w=world();Object.assign(w.record.budget,{pressure:'grow',pressureSince:19});
 w.update(19);assert.equal(w.record.expansion.capacityReason,'OBSERVING_DEMAND');
 w.home.room.storage.store.energy=20001;w.update(519);
 assert.equal(w.record.expansion.capacityReason,'STARTUP_SHORTFALL');
 assert.equal(w.record.expansion.remotes.length,0);assert.ok(w.record.investment.gap>0);
 w.home.room.storage.store.energy=90000;w.update(544);assert.equal(w.record.expansion.remotes.length,1);
 w.record.budget.remoteTarget=0;w.home.objects[w.h.constants.FIND_HOSTILE_CREEPS]=[{id:'raider',owner:{username:'Invader'},pos:position(20,20,w.home.room.name),body:[{type:'attack',hits:100}],hits:100,hitsMax:100}];
 w.update(2044);assert.equal(w.record.expansion.capacityReason,'HOME_THREAT');assert.equal(w.record.expansion.remotes.length,1);
});

test('loss of the last local carrier uses available spawn energy before any remote crew',()=>{
 const w=world(),src=w.colony().sources[0];
 const miner=w.h.addWorker(w.home.room,'miner');Object.assign(miner.memory,{role:'miner',sourceId:src.id});
 w.home.room.energyAvailable=750;w.home.room.energyCapacityAvailable=800;
 const plan={sources:[{id:src.id,work:1,carry:14,travel:12,reachable:true,slots:2}],workerWork:0};
 const r=w.h.load('economy.production').request(w.colony(),plan);assert.equal(r.role,'hauler');assert.equal(r.body.length,14);
});

test('funded child spending and a falling reserve influence the residual once',()=>{
 const w=world(),budget=w.h.load('economy.budget'),record=w.record;
 record.staffing={requiredWorkerWork:25};
 w.home.room.storage.store.energy=100000;budget.update(w.colony(),record);const before=record.budget.remoteDemand;
 record.claimReserve=15000;budget.update(w.colony(),record);assert.equal(record.budget.remoteDemand,before+10);
 record.claimReserve=0;w.h.Game.time+=500;w.home.room.storage.store.energy-=25000;
 budget.update(w.colony(),record);assert.equal(record.budget.stockDeltaPerTick,-50);
 assert.equal(record.budget.remoteShortfall,50);
});

test('falling below reserve after admission defers startup but preserves an established profitable replacement',()=>{
 const w=world();w.update(19);finishStartup(w.h,w.record);w.update(1019);const [first,op]=w.record.expansion.remotes;
 first.reason='UNSAFE_REMOTE';
 const scout=w.h.addWorker(w.home.room,'scout');scout.memory.role='scout';
 w.home.room.storage.store.energy=w.record.budget.reserveFloor-1;
 const request=()=>w.h.load('operations.remote').request(w.colony(),w.mem,w.record);
 assert.equal(request(),null);
 op.delivered=1500;op.deliverySample={tick:19,delivered:1500,rate:7};
 assert.equal(request().role,'remoteHauler');
});

test('before storage, a needed adjacent survey precedes the wider claim survey',()=>{
 const w=world();
 delete w.record.budget;delete w.home.room.storage;
 w.h.Game.time=650;
 const far='E21S47';
 w.mem.claimRanking={rooms:[],resurvey:[far],tick:650};
 w.h.Game.map.findRoute=(from,to)=>[{room:to,exit:3}];
 const scout=w.h.addWorker(w.home.room,'scout');scout.memory.role='scout';
 w.h.load('operations.scout').run(scout,w.mem);
 assert.ok([w.a.room.name,w.b.room.name].includes(scout.memory.targetRoom));
});

test('ownership of a former remote releases the slot after its last assigned crew returns',()=>{
  const {h,record,update}=world();
  update(19);
  const old=record.expansion.remote, room=h.Game.rooms[old.room];
  room.controller.my=true;room.controller.owner={username:'test'};
  h.Game.time=20;update(20);
  assert.ok(!record.expansion.remotes.some(o=>o.room===room.name));
  assert.equal(record.expansion.remote,undefined);
});

test('an enclosed room with demand requests imports and stops surveying owned exits',()=>{
  const w=world();w.a.controller.my=true;w.b.controller.my=true;
  w.update(19);
  assert.equal(w.record.expansion.capacityReason,'IMPORT_FROM_FRONTIER');
  assert.equal(w.record.expansion.surveyedAt,undefined);
});
test('a pre-storage mine recomputes its net from actual home deliveries',()=>{
  const w=world();w.update(19);const op=w.record.expansion.remote;
  delete w.record.budget;delete w.home.room.storage;
  op.deliverySample={tick:19,delivered:0,rate:0};w.update(20);
  assert.ok(op.netIncome<0);
});

test('a recovering sponsor holds one affordable source, recalculates a deficit, and releases only accepted bodies',()=>{
 const w=world(true),bank=w.home.room.storage,rec=w.record;
 bank.store.energy=rec.budget.reserveFloor+800;
 rec.budget.recovery={surplus:2};
 w.update(19);
 const first=rec.investment;
 assert.equal(rec.expansion.remotes.length,0);assert.equal(first.available,800);
 assert.equal(first.gap,first.cost-800);assert.equal(first.eta,Math.ceil(first.gap/2));
 assert.ok(first.net>0 && first.payback>0);
 assert.equal(w.h.load('industry.stock').spendable(rec,w.home.room)<0,true);
 w.h.reset();
 const restored=w.h.Memory.enclave.colonies[w.home.room.name];
 bank.store.energy=restored.budget.reserveFloor+first.cost;
 w.update(44);
 assert.equal(restored.investment.sourceId,first.sourceId);assert.equal(restored.investment.gap,0);
 assert.equal(restored.expansion.remotes.length,1);
 const op=restored.expansion.remote,model=w.h.load('economy.investment'),bodies=w.h.load('economy.remotecrew');
 const body=bodies.hauler(Math.min(12,op.carry));
 model.spawned(restored,op,{role:'remoteHauler',body},'accepted',bodies.price(body));
 assert.equal(restored.investment.remaining,first.cost-bodies.price(body));
 const pending=model.quote(w.home.room,restored,w.h.Memory.enclave,op,false);
 assert.equal(pending.cost,restored.investment.remaining);
 const ha=w.role('accepted','remoteHauler',op);ha.spawning=true;ha.body=body.map(type=>({type,hits:100}));
 assert.equal(model.quote(w.home.room,restored,w.h.Memory.enclave,op,false).cost,pending.cost);
 w.update(1069);assert.equal(restored.expansion.remotes.length,1);
});

test('unsafe intel pauses the same escrow; failed routes, ownership, cancellation and stale plans release it',()=>{
 for(const cause of ['path','sponsor','claim','cancel','stalled']){
  const w=world(),rec=w.record;
  if(cause==='cancel')w.home.room.storage.store.energy=rec.budget.reserveFloor;
  w.update(19);const id=rec.investment.sourceId,room=rec.investment.room,op=rec.expansion.remote;
  w.h.Game.time=20;w.mem.intel[room].unsafeUntil=100;
  const model=w.h.load('economy.investment'),reconcile=()=>model.reconcile(w.colony(),rec,w.mem);
  reconcile();assert.equal(rec.investment.decision,'ROUTE_INTERRUPTED');assert.equal(rec.investment.sourceId,id);
  delete w.mem.intel[room].unsafeUntil;w.h.Game.time=25;reconcile();assert.equal(rec.investment.sourceId,id);
  if(cause==='path')op.routeValid=false;
  if(cause==='sponsor'){
   const other=w.h.addRoom('E01S01');w.mem.colonies[other.room.name]={expansion:{remotes:[{room,sourceId:'peer'}]}};
  }
  if(cause==='claim')w.mem.claimMission={target:room};
  if(cause==='cancel')rec.budget.remoteTarget=0;
  if(cause==='stalled'){w.h.Game.time=1600;rec.investment.checked=1599;w.mem.intel[room].lastSeen=1600;}
  reconcile();assert.equal(rec.investment,undefined,cause);
 }
});

test('legacy unpaid startup and shared productive replacements reserve only missing viable bodies',()=>{
 const w=world(true);w.update(19);const rec=w.record,one=rec.expansion.remote;
 delete rec.investment;delete rec.replacementReserve;
 w.h.Game.time=25;const model=w.h.load('economy.investment');
 model.reconcile(w.colony(),rec,w.mem);assert.equal(rec.investment.sourceId,one.sourceId);
 delete rec.investment;one.delivered=10000;
 const second=w.mem.intel[one.room].sources.find(s=>s.id!==one.sourceId);
 const two={...one,sourceId:second.id,delivered:5000};rec.expansion.remotes.push(two);
 const haul=w.role('partial','remoteHauler',one);haul.body=[{type:'carry',hits:100},{type:'move',hits:100}];
 const expiring=w.role('old','remoteMiner',two);expiring.ticksToLive=1;
 model.reconcile(w.colony(),rec,w.mem);
 assert.equal(rec.replacementReserve,2*750+(2*one.carry-1)*100+1300);
 w.mem.intel[one.room].reservation='test';w.mem.intel[one.room].reservationUntil=4000;
 model.reconcile(w.colony(),rec,w.mem);assert.equal(rec.replacementReserve,2*750+(2*one.carry-1)*100);
});

test('new evidence that a funded startup cannot repay releases cash before another crew is ordered',()=>{
 const w=world(true);w.update(19);const rec=w.record,op=rec.expansion.remote;
 rec.expansion.remotes.push({...op,sourceId:'comparable',room:w.a.room.name,deliverySample:{tick:20,from:1,rate:1},delivered:200});
 w.h.Game.time=25;w.h.load('economy.investment').reconcile(w.colony(),rec,w.mem);
 assert.equal(rec.investment,undefined);
 assert.equal(op.retiring,true);
});

test('a proposal with positive recurring net but excessive repayment time is ineligible',()=>{
 const w=world();const op={room:w.a.room.name,sourceId:'large',travel:125,carry:59,reserve:true,grossIncome:9.95};
 const model=w.h.load('economy.investment'),q=model.quote(w.home.room,w.record,w.mem,op,false);
 assert.ok(q.net>=2 && q.payback>3000);
 assert.equal(model.propose(w.home.room,w.record,w.mem,op),'PAYBACK_TOO_LONG');
 assert.equal(w.record.investment,undefined);
});

test('a room keeps its viable savings candidate when relative survey scores change',()=>{
 const w=world(true);w.home.room.storage.store.energy=w.record.budget.reserveFloor;
 w.update(19);const chosen=w.record.investment.sourceId;
 w.h.load('movement.remote').distance=(_,p)=>p.roomName===w.record.investment.room ? 35 : 12;
 w.update(44);assert.equal(w.record.investment.sourceId,chosen);
});

function fundedStartup(twoSources=false){
 const w=world(twoSources);
 w.update(19);
 const op=w.record.expansion.remote;
 assert.equal(w.record.investment.decision,'FUNDED');
 assert.equal(w.record.investment.remaining,3250);
 w.h.addWorker(w.home.room,'surveyor').memory.role='scout';
 const record=()=>w.h.Memory.enclave.colonies[w.home.room.name];
 const request=()=>w.h.load('operations.remote').request(w.colony(),w.h.Memory.enclave,record());
 return {...w,op,recordNow:record,request};
}

// Independent settled receipts change the startup estimate. A fully staffed peer
// should never be the reason the spawn coordinator declines the new source.
function addPeer(w,staffed=true){
 const away=w.op.room===w.a.room.name?w.b:w.a;
 const peer={...w.op,room:away.room.name,sourceId:away.objects[w.h.constants.FIND_SOURCES][0].id,
  delivered:500,deliverySample:{tick:20,from:1,delivered:500,rate:1}};
 w.record.expansion.remotes.push(peer);
 if(staffed){
  w.role('peerMiner','remoteMiner',peer);
  const haul=w.role('peerHauler','remoteHauler',peer);
  haul.body=w.h.load('economy.remotecrew').hauler(peer.carry).map(type=>({type,hits:100}));
  w.role('peerReserve','reserver',peer).body=[{type:'claim',hits:100}];
 }
 return peer;
}

test('a funded 3250 startup repriced to -2.58 net cannot request its first 1200 hauler',()=>{
 const w=fundedStartup();
 assert.equal(w.h.load('economy.remotecrew').price(w.request().body),1200);
 addPeer(w);
 const q=w.h.load('economy.investment').quote(w.home.room,w.record,w.mem,w.op,false);
 assert.equal(q.net.toFixed(2),'-2.58');
 assert.equal(q.constraint,'UNPROFITABLE_REMOTE');
 assert.equal(w.request(),null);
});

test('a funded route whose positive net now exceeds the payback limit cannot buy a body',()=>{
 const w=fundedStartup(),model=w.h.load('economy.investment');
 Object.assign(w.op,{travel:125,carry:59,grossIncome:9.95});
 const q=model.quote(w.home.room,w.record,w.mem,w.op,false);
 assert.ok(q.net>=2 && q.payback>3000);
 assert.equal(q.constraint,'PAYBACK_TOO_LONG');
 assert.equal(w.request(),null);
});

for(const legacy of [false,true])test('partial startup cannot buy remaining crew after repricing, retained pledge '+!legacy,()=>{
 const w=fundedStartup(),bodies=w.h.load('economy.remotecrew');
 w.h.load('economy.investment').spawned(w.record,w.op,{role:'remoteMiner',body:bodies.miner},'installed',750);
 w.op.spawnEnergy=750;
 w.role('installed','remoteMiner',w.op);
 if(legacy)delete w.record.investment;
 addPeer(w);
 w.h.reset();
 assert.equal(w.request(),null);
 assert.equal(w.recordNow().expansion.remotes[0].spawnEnergy,750);
 assert.equal(w.recordNow().investment?.remaining,legacy?undefined:2500);
});

test('an unprofitable startup yields the spawn to a profitable established replacement',()=>{
 const w=fundedStartup(),peer=addPeer(w,false);
 // An arbitration tie would otherwise choose the unproductive source.
 assert.ok(w.op.room.localeCompare(peer.room)<0);
 peer.grossIncome=10;peer.deliverySample.rate=5;
 w.op.grossIncome=1;
 assert.ok(w.h.load('economy.budget').remoteNet(peer)>0);
 assert.equal(w.request()?.sourceId,peer.sourceId);
 assert.equal(w.request().role,'remoteHauler');
 assert.equal(w.record.investment.remaining,3250);
});

for(const cause of ['shortfall','claim','unsafe','route','source','boundary','path refresh','home capacity'])
 test('current startup authorization respects '+cause,()=>{
 const w=fundedStartup(),info=w.mem.intel[w.op.room];
 if(cause==='shortfall')w.home.room.storage.store.energy=w.record.budget.reserveFloor+3249;
 if(cause==='claim')w.mem.claimMission={target:w.op.room};
 if(cause==='unsafe')info.unsafeUntil=100;
 if(cause==='route')w.op.routeValid=false;
 if(cause==='source')info.sources[0].slots=[];
 if(cause==='boundary')w.h.Game.map.describeExits=()=>({});
 if(cause==='path refresh'){w.h.Game.time=119;w.h.load('movement.remote').distance=()=>null;}
 if(cause==='home capacity')w.home.controller.level=2;
 assert.equal(w.request(),null);
});

test('a legacy second startup can draw only cash beyond the funded source commitment',()=>{
 const w=fundedStartup(),peer=addPeer(w,false);
 peer.delivered=0;delete peer.deliverySample;
 // The owner is temporarily unsafe; the other source still has a safe route.
 w.mem.intel[w.op.room].unsafeUntil=100;
 w.home.room.storage.store.energy=w.record.budget.reserveFloor+3250;
 assert.equal(w.request(),null);
 w.home.room.storage.store.energy+=3250;
 assert.equal(w.request()?.sourceId,peer.sourceId);
 assert.equal(w.record.investment.remaining,3250);
});

// Keep the colony's local staffing fulfilled. Run the real main loop, arbiter,
// spawn intent, accounting and reconciliation. Capture amounts at the boundary
// because main replaces the colony record and update can remove a retired mine.
function runStartupTick(w,tick){
 const h=w.h,events=[];
 h.Game.time=tick;
 h.load('economy.production').request=()=>null;
 const remote=h.load('operations.remote'),model=h.load('economy.investment');
 const originalRequest=remote.request,originalReconcile=model.reconcile;
 remote.request=(...args)=>{events.push('arbitrate');return originalRequest(...args);};
 let before;
 model.reconcile=(colony,rec,mem)=>{
  events.push('reconcile');
  const op=rec.expansion.remotes.find(o=>o.sourceId===w.op.sourceId);
  before={spent:op.spawnEnergy,held:rec.investment?.remaining,pending:rec.pendingRemote?.role};
  return originalReconcile(colony,rec,mem);
 };
 try{h.tick();}finally{remote.request=originalRequest;model.reconcile=originalReconcile;}
 assert.deepEqual(events,['arbitrate','reconcile']);
 assert.deepEqual(Object.keys(h.Memory.enclave.alerts),[]);
 return before;
}

for(const tick of [24,25])test('main rejects repriced startup before reconciliation on tick '+tick,()=>{
 const w=fundedStartup();addPeer(w);
 w.h.addWorker(w.home.room,'local1');w.h.addWorker(w.home.room,'local2');
 w.h.reset();
 const protectedCash=w.h.load('economy.funding').protectedCash;
 const before=runStartupTick(w,tick);
 assert.deepEqual(w.home.spawn.calls.map(c=>c.opts.memory.role),[]);
 assert.deepEqual(before,{spent:0,held:3250,pending:undefined});
 if(tick===24){
  assert.equal(w.recordNow().investment.remaining,3250);
  runStartupTick(w,25);
 }
 const rec=w.recordNow();
 assert.equal(rec.investment,undefined);
 assert.ok(!rec.expansion.remotes.some(o=>o.sourceId===w.op.sourceId && !o.retiring));
 assert.equal(protectedCash(rec),protectedCash(rec,'startup'));
 assert.equal(w.home.spawn.calls.length,0);
});

for(const result of [0,-6])test('main charges a funded startup exactly once only on accepted intent, result '+result,()=>{
 const w=fundedStartup();
 w.h.addWorker(w.home.room,'local1');w.h.addWorker(w.home.room,'local2');
 w.home.spawn.result=result;w.h.reset();
 const before=runStartupTick(w,24),calls=w.home.spawn.calls;
 assert.equal(calls.length,1);assert.equal(calls[0].opts.memory.sourceId,w.op.sourceId);
 assert.equal(w.h.load('economy.remotecrew').price(calls[0].body),1200);
 assert.deepEqual(before,result===0?{spent:1200,held:2050,pending:'remoteHauler'}:{spent:0,held:3250,pending:undefined});
 assert.equal(w.recordNow().investment.remaining,before.held);
});

test('a separately affordable legacy startup cannot debit another mine or its replacement reserve',()=>{
 const w=fundedStartup(),peer=addPeer(w,false);
 peer.delivered=0;delete peer.deliverySample;
 w.record.replacementReserve=1700;
 w.mem.intel[w.op.room].unsafeUntil=100;
 const request=w.request();
 assert.equal(request?.sourceId,peer.sourceId);
 w.h.load('economy.investment').spawned(w.record,peer,request,'accepted',1200);
 assert.equal(w.record.investment.remaining,3250);
 assert.equal(w.record.replacementReserve,1700);
});

for(const cause of ['stalled','unowned storage','destroyed storage'])test('a startup awaiting cancellation cannot renew its pledge by spawning: '+cause,()=>{
 const w=fundedStartup();
 if(cause==='stalled'){
  w.h.Game.time=1521;
  w.record.investment.checked=w.op.checked=w.mem.intel[w.op.room].lastSeen=1520;
 }else if(cause==='unowned storage')w.home.room.storage.my=false;
 else delete w.home.room.storage;
 assert.equal(w.request(),null);
 w.h.load('economy.investment').reconcile(w.colony(),w.record,w.mem);
 assert.equal(w.record.investment,undefined);
});

function staffSource(w,op,carry=op.carry){
 w.role('miner-'+op.sourceId,'remoteMiner',op);
 const haul=w.role('haul-'+op.sourceId,'remoteHauler',op);
 haul.body=w.h.load('economy.remotecrew').hauler(carry).map(type=>({type,hits:100}));
 return haul;
}
function sharedStartups(){
 const w=fundedStartup(true),other={...w.op,sourceId:w.mem.intel[w.op.room].sources.find(s=>s.id!==w.op.sourceId).id};
 w.record.expansion.remotes.unshift(other);
 staffSource(w,w.op);staffSource(w,other);
 return {...w,other};
}

test('two fully staffed unpaid sources cannot order an unfunded shared reserver',()=>{
 const w=sharedStartups(),bank=w.home.room.storage.store,f=w.record.investment;
 bank.energy=w.record.budget.reserveFloor;
 assert.equal(w.request(),null);
 assert.equal(f.reservation,1300);assert.equal(f.remaining,1300);assert.equal(f.gap,1300);
 bank.energy+=1300;
 assert.equal(w.request()?.sourceId,f.sourceId);
 const info=w.mem.intel[w.op.room];info.reservation='test';info.reservationUntil=4000;
 assert.equal(w.request(),null);assert.equal(f.remaining,0);
 info.reservationUntil=w.h.Game.time+50;
 assert.equal(w.request()?.sourceId,f.sourceId);assert.equal(f.remaining,1300);
});

test('shared reservation handoff survives retirement and reset, and charges only an accepted body',()=>{
 const w=sharedStartups();
 w.op.retiring=true;
 w.h.load('economy.investment').reconcile(w.colony(),w.record,w.mem);
 w.h.addWorker(w.home.room,'local1');w.h.addWorker(w.home.room,'local2');w.h.reset();
 const rec=w.recordNow(),other=rec.expansion.remotes.find(s=>s.sourceId===w.other.sourceId);
 w.home.room.storage.store.energy=rec.budget.reserveFloor;
 assert.equal(w.request(),null);
 w.home.room.storage.store.energy=220000;
 w.h.load('economy.production').request=()=>null;
 const spawn=()=>w.h.load('economy.spawn').run(w.colony(),w.h.Memory.enclave,rec);
 w.home.spawn.result=-6;spawn();assert.equal(w.home.spawn.calls.at(-1).opts.memory.sourceId,other.sourceId);
 assert.equal(other.spawnEnergy,0);assert.equal(rec.pendingRemote,undefined);
 w.home.spawn.result=0;spawn();assert.equal(other.spawnEnergy,1300);
 w.h.reset();assert.equal(w.request(),null);
 const pending=w.recordNow().pendingRemote;
 const arrived=w.role(pending.name,'reserver',other);arrived.spawning=true;
 assert.equal(w.request(),null);assert.equal(w.recordNow().expansion.remotes.find(s=>s.sourceId===other.sourceId).spawnEnergy,1300);
});

for(const reason of ['NO_ECONOMIC_ROUTE','SOURCE_UNAVAILABLE','lost slots','expired interruption'])test('an invalid delivered peer cannot debit another room for a reserver: '+reason,()=>{
 const w=sharedStartups();delete w.record.investment;
 w.op.startupPaid=true; // prior commissioning completed; this reserver has no retained startup pledge
 w.other.delivered=1000;
 w.other.reason=reason==='expired interruption'?'STALE_INTEL':reason==='lost slots'?'ACTIVE':reason;
 if(reason==='lost slots')w.mem.intel[w.other.room].sources.find(s=>s.id===w.other.sourceId).slots=[];
 if(reason==='NO_ECONOMIC_ROUTE')w.other.routeValid=false;
 if(reason==='expired interruption')w.other.checked=w.h.Game.time-1501;
 const productive=addPeer(w,false);productive.deliverySample.rate=7;
 staffSource(w,productive,8);
 w.h.Game.time=25;
 const model=w.h.load('economy.investment');model.reconcile(w.colony(),w.record,w.mem);
 assert.equal(w.record.replacementReserve,1700);
 const req=w.request();assert.equal(req?.role,'reserver');assert.equal(req.sourceId,w.op.sourceId);
 model.spawned(w.record,w.op,req,'new-reserver',1300);
 assert.equal(w.record.replacementReserve,1700);
});

test('an interrupted productive source retains one room reservation only during its grace period',()=>{
 const w=sharedStartups();delete w.record.investment;
 w.other.delivered=1000;w.other.reason='UNSAFE_REMOTE';
 const model=w.h.load('economy.investment');w.h.Game.time=25;model.reconcile(w.colony(),w.record,w.mem);
 assert.equal(w.record.replacementReserve,1300);
 assert.equal(w.record.investment?.reservation || 0,0);
 w.h.Game.time=1550;model.reconcile(w.colony(),w.record,w.mem);
 assert.equal(w.record.replacementReserve,0);
});

test('a competing startup protects the live pledge after hauler death and releases a real cost decrease',()=>{
 const w=fundedStartup(),other=addPeer(w,false),f=w.record.investment;
 delete other.deliverySample;other.delivered=0;
 const model=w.h.load('economy.investment'),bodies=w.h.load('economy.remotecrew'),body=bodies.hauler(12);
 model.spawned(w.record,w.op,{role:'remoteHauler',body},'lost',1200);
 assert.equal(f.remaining,2050);
 w.h.Game.time=21;w.mem.intel[w.op.room].unsafeUntil=100;
 delete w.record.pendingRemote; // body was visible and then killed
 w.home.room.storage.store.energy=w.record.budget.reserveFloor+2050+3250;
 assert.equal(w.request(),null);
 assert.equal(f.cost,3250);assert.equal(f.remaining,3250);assert.equal(f.advanced,19);
 const returned=w.role('replacement','remoteHauler',w.op);returned.body=body.map(type=>({type,hits:100}));
 assert.equal(w.request()?.sourceId,other.sourceId);
 assert.equal(f.remaining,2050);assert.equal(f.advanced,19);
});

test('route and workforce repricing protects the next purchase without renewing a stalled pledge',()=>{
 const w=fundedStartup(),f=w.record.investment;
 w.h.Game.time=119;w.h.load('movement.remote').distance=()=>50;
 const req=w.request();
 assert.equal(req?.role,'remoteHauler');assert.equal(f.cost,3250);assert.equal(f.remaining,4250);
 w.h.load('economy.investment').spawned(w.record,w.op,req,'buy',1200);
 assert.equal(f.remaining,3050);
 w.h.Game.time=125;w.op.checked=125;
 w.h.load('economy.investment').reconcile(w.colony(),w.record,w.mem);
 assert.equal(f.advanced,119);
 w.h.Game.time=1621;f.checked=1620;w.op.checked=1620;
 assert.equal(w.request(),null);
 w.h.load('economy.investment').reconcile(w.colony(),w.record,w.mem);
 assert.equal(w.record.investment,undefined);
});

test('capacity loss and restoration reprice hauling without another path search',()=>{
 const w=fundedStartup();staffSource(w,w.op,6);
 const distance=w.h.load('movement.remote');distance.distance=()=>assert.fail('unnecessary path search');
 w.home.room.energyCapacityAvailable=1200;
 assert.equal(w.request(),null);assert.equal(w.record.investment.remaining,0);
 w.home.room.energyCapacityAvailable=1800;
 assert.equal(w.request()?.role,'reserver');assert.equal(w.record.investment.remaining,1900);
 w.home.room.energyCapacityAvailable=1200;
 const info=w.mem.intel[w.op.room];info.reservation='test';info.reservationUntil=w.h.Game.time+4000;
 assert.equal(w.request()?.role,'remoteHauler');
 info.reservationUntil=w.h.Game.time+10;
 assert.equal(w.request(),null);
});

for(const cause of ['absent','unowned'])test('a reconciled '+cause+' storage restores pre-storage mining across reset',()=>{
 const w=fundedStartup(),storage=w.home.room.storage;
 if(cause==='absent')delete w.home.room.storage;else storage.my=false;
 assert.equal(w.request(),null);
 w.h.load('economy.investment').reconcile(w.colony(),w.record,w.mem);
 assert.ok(w.record.budget);w.h.reset();
 const op=w.recordNow().expansion.remotes[0];
 assert.equal(w.request()?.role,'remoteHauler');
 op.routeValid=false;assert.equal(w.request(),null);op.routeValid=true;
 op.grossIncome=1;assert.equal(w.request(),null);op.grossIncome=10;
 w.home.controller.level=2;assert.equal(w.request(),null);w.home.controller.level=5;
 storage.my=true;w.home.room.storage=storage;storage.store.energy=w.recordNow().budget.reserveFloor;
 assert.equal(w.request(),null);op.delivered=50;assert.equal(w.request()?.role,'remoteHauler');
});

for(const distance of [25,null])test('update persists an exhausted same-tick path even for a busy spawn: '+distance,()=>{
 const w=fundedStartup();let calls=0;
 w.h.Game.time=119;w.home.spawn.spawning={name:'other'};
 w.h.load('core.runtime').optionalWorkAllowed=()=>calls===0;
 w.h.load('movement.remote').distance=()=>{calls++;return distance;};
 w.request();w.update(119);
 assert.equal(calls,1);assert.equal(w.op.checked,119);assert.equal(w.op.routeValid,distance!==null);
 w.update(120);assert.equal(calls,1);
});

test('CPU exhaustion defers only fresh searches and an established replacement still wins',()=>{
 const w=fundedStartup(true),other=addPeer(w,false);
 delete other.deliverySample;other.delivered=0;
 const productive={...other,sourceId:w.mem.intel[other.room].sources[1].id,delivered:500};
 w.record.expansion.remotes.push(productive);
 let calls=0;w.h.Game.time=119;
 w.h.load('movement.remote').distance=()=>{calls++;return null;};
 w.h.load('core.runtime').optionalWorkAllowed=()=>calls<1;
 const req=w.request();
 assert.equal(calls,1);assert.equal(req?.sourceId,productive.sourceId);
 assert.equal(w.request()?.sourceId,productive.sourceId);
 w.update(119);assert.equal(other.checked,19);
 w.h.load('core.runtime').optionalWorkAllowed=()=>true;w.h.load('movement.remote').distance=()=>25;
 w.update(120);assert.equal(other.checked,120);
});

test('a surveyed pledge awaiting admission is repriced before a competing source can spend',()=>{
 const w=fundedStartup(),other=addPeer(w,false),f=w.record.investment;
 other.delivered=0;delete other.deliverySample;
 w.record.expansion.remotes=[other];w.record.expansion.remote=other;
 f.remaining=2050;
 w.home.room.storage.store.energy=w.record.budget.reserveFloor+2050+3250;
 assert.equal(w.request(),null);
 assert.equal(f.cost,3250);assert.equal(f.remaining,3250);
 w.home.room.storage.store.energy+=1200;
 assert.equal(w.request()?.sourceId,other.sourceId);
});

test('a new replacement need cannot consume another source provision between samples',()=>{
 const w=sharedStartups(),rec=w.record,model=w.h.load('economy.investment');
 delete rec.investment;w.op.delivered=400;w.other.retiring=true;
 w.role('cover','reserver',w.op).body=[{type:'claim',hits:100}];
 const other=addPeer(w,false);other.deliverySample.rate=7;staffSource(w,other,8);
 w.h.Game.time=25;model.reconcile(w.colony(),rec,w.mem);
 assert.equal(rec.replacementReserve,1700);
 delete w.h.Game.creeps['miner-'+w.op.sourceId];
 const req=w.request();assert.equal(req.sourceId,w.op.sourceId);assert.equal(req.role,'remoteMiner');
 model.spawned(rec,w.op,req,'new-miner',750);
 assert.equal(rec.replacementReserve,1700);
});

test('expired startup cannot revive its progress deadline through request-time repricing',()=>{
 const w=fundedStartup(),f=w.record.investment;
 f.available=0;f.gap=3250;f.checked=w.op.checked=w.mem.intel[w.op.room].lastSeen=1520;
 w.h.Game.time=1521;
 assert.equal(w.request(),null);assert.equal(f.advanced,19);
 w.h.load('economy.investment').reconcile(w.colony(),w.record,w.mem);
 assert.equal(w.record.investment,undefined);
});

test('a CPU-deferred passage detour resumes without rejecting or repeating the direct search',()=>{
 const w=fundedStartup();let direct=0,detours=0,allowed=true;
 w.mem.lastPassage={goal:{room:w.op.room,home:w.home.room.name}};
 w.h.Game.time=119;w.h.load('core.runtime').optionalWorkAllowed=()=>allowed;
 w.h.context.PathFinder.search=(_from,_goal,opts)=>{
  if(opts.maxRooms===2){direct++;allowed=false;return {incomplete:true,path:[],cost:0};}
  detours++;return {incomplete:false,path:[{}],cost:27};
 };
 assert.equal(w.request(),null);
 const update=()=>w.h.load('operations.remote').update(w.colony(),w.mem,w.record);
 update();assert.equal(w.op.checked,19);assert.notEqual(w.op.routeValid,false);
 w.h.Game.time=120;allowed=true;update();
 assert.equal(w.op.travel,27);assert.equal(w.op.checked,120);
 assert.equal(direct,1);assert.equal(detours,1);
});

test('a failed owner path hands the shared reservation to the other source in the same arbitration',()=>{
 const w=sharedStartups();delete w.record.investment;
 w.h.Game.time=119;w.other.checked=119;
 w.h.load('movement.remote').distance=()=>null;
 assert.equal(w.request()?.sourceId,w.other.sourceId);
 assert.equal(w.request()?.role,'reserver');
});

test('a newly invalid productive source cannot order a reserver against stale active status',()=>{
 const w=fundedStartup();delete w.record.investment;
 w.op.delivered=500;w.op.routeValid=false;staffSource(w,w.op);
 assert.equal(w.request(),null);
});

test('a secondary startup leaves cash for an unfunded shared reservation before buying its miner',()=>{
 const w=sharedStartups();delete w.record.investment;
 delete w.h.Game.creeps['miner-'+w.other.sourceId];
 const bank=w.home.room.storage.store;
 bank.energy=w.record.budget.reserveFloor+750;
 assert.equal(w.request(),null);
 bank.energy+=1300;
 assert.equal(w.request()?.role,'remoteMiner');assert.equal(w.request()?.sourceId,w.other.sourceId);
});

test('capacity refresh preserves withdrawn yield on a neutral startup',()=>{
 const w=fundedStartup();
 w.home.room.energyCapacityAvailable=1200;w.update(20);
 assert.equal(w.op.reserve,false);
 w.op.grossIncome=1;
 assert.equal(w.request(),null);
});

for(const role of ['remoteMiner','reserver'])test('live pledge reprices a lost '+role+' once across pending, visible and absent states',()=>{
 const w=fundedStartup(),model=w.h.load('economy.investment'),bodies=w.h.load('economy.remotecrew');
 const f=w.record.investment,body=role==='reserver'?bodies.reserver:bodies.miner,cost=bodies.price(body);
 model.spawned(w.record,w.op,{role,body},'accepted',cost);
 w.h.Game.time=20;w.request();assert.equal(f.remaining,3250-cost);
 const c=w.role('accepted',role,w.op);c.body=body.map(type=>({type,hits:100}));c.spawning=true;
 model.reconcile(w.colony(),w.record,w.mem);assert.equal(w.record.pendingRemote,undefined);
 w.request();assert.equal(f.remaining,3250-cost);
 delete w.h.Game.creeps.accepted;w.h.Game.time=21;
 w.request();assert.equal(f.remaining,3250);assert.equal(f.cost,3250);assert.equal(f.advanced,19);
});

test('an accepted productive reserver draws only its own sampled provision after reset',()=>{
 const w=sharedStartups();delete w.record.investment;
 w.op.delivered=500;w.other.retiring=true;
 const other=addPeer(w,false);other.deliverySample.rate=7;staffSource(w,other,8);
 w.h.Game.time=25;w.h.load('economy.investment').reconcile(w.colony(),w.record,w.mem);
 assert.equal(w.record.replacementReserve,3000);
 w.h.reset();
 const req=w.request(),rec=w.recordNow(),op=rec.expansion.remotes.find(p=>p.sourceId===req.sourceId);
 assert.equal(op.sourceId,w.op.sourceId);assert.equal(req.role,'reserver');
 w.h.load('economy.investment').spawned(rec,op,req,'accepted',1300);
 assert.equal(rec.replacementReserve,1700);
 assert.notEqual(w.request()?.sourceId,op.sourceId);
});

test('capacity changes reopen a physically reachable marginal route without reopening a failed path',()=>{
 for(const distance of [150,null]){
  const w=fundedStartup();let paths=0;
  w.h.load('movement.remote').distance=()=>{paths++;return distance;};
  w.update(119);
  assert.equal(w.op.reason,'NO_ECONOMIC_ROUTE');assert.equal(paths,1);
  w.h.Game.time=120;w.home.room.energyCapacityAvailable=1200;
  assert.equal(w.request()?.role,distance===null?undefined:'remoteHauler');
  w.update(120);
  assert.equal(w.op.routeValid,distance!==null);assert.equal(paths,1);
  w.home.room.energyCapacityAvailable=1800;
  assert.equal(w.request(),null);assert.equal(paths,1);
 }
});

test('a rejected reservation owner yields to an independently funded productive reserver',()=>{
 const w=sharedStartups();w.other.delivered=500;w.op.grossIncome=1;
 w.h.Game.time=21;
 const f=w.record.investment;f.remaining=1300;
 w.home.room.storage.store.energy=w.record.budget.reserveFloor+1300;
 assert.equal(w.request(),null);
 w.home.room.storage.store.energy+=1300;
 const req=w.request();assert.equal(req?.role,'reserver');assert.equal(req.sourceId,w.other.sourceId);
 w.h.load('economy.investment').spawned(w.record,w.other,req,'productive',1300);
 assert.equal(f.remaining,1300);assert.equal(f.reservation,1300);
 w.h.Game.time=22;assert.equal(w.request(),null);assert.equal(f.remaining,1300);
 w.h.Game.time=25;w.h.load('economy.investment').reconcile(w.colony(),w.record,w.mem);
 assert.equal(w.record.investment,undefined);
});

test('a deferred detour resumes after serialized Memory and invalidates when its storage anchor changes',()=>{
 for(const replaceAnchor of [false,true]){
  const w=fundedStartup();let direct=0,detours=0,allowed=true;
  w.mem.lastPassage={goal:{room:w.op.room,home:w.home.room.name}};
  w.h.Game.time=119;w.h.load('core.runtime').optionalWorkAllowed=()=>allowed;
  w.h.context.PathFinder.search=(_from,_goal,opts)=>{
   if(opts.maxRooms===2){direct++;allowed=false;return {incomplete:true,path:[],cost:0};}
   detours++;return {incomplete:false,path:[{}],cost:27};
  };
  assert.equal(w.request(),null);
  w.h.persistMemory();w.h.Game.time=120;allowed=true;
  if(replaceAnchor)w.home.room.storage={...w.home.room.storage,id:'new-bank',pos:position(27,27,w.home.room.name)};
  const update=()=>w.h.load('operations.remote').update(w.colony(),w.h.Memory.enclave,w.recordNow());
  update();
  if(replaceAnchor){assert.equal(direct,2);assert.equal(detours,0);w.h.persistMemory();w.h.Game.time++;allowed=true;update();}
  assert.equal(w.recordNow().expansion.remotes[0].travel,27);
  assert.equal(direct,replaceAnchor?2:1);assert.equal(detours,1);
 }
});

function partiallyStaffedStartup(){
 const w=fundedStartup(),model=w.h.load('economy.investment'),bodies=w.h.load('economy.remotecrew');
 const other=addPeer(w,false);other.delivered=0;delete other.deliverySample;
 const f=w.record.investment;
 model.spawned(w.record,w.op,{role:'remoteMiner',body:bodies.miner},'installed',750);
 const miner=w.role('installed','remoteMiner',w.op),hauler=w.role('arrived','remoteHauler',w.op);
 hauler.body=bodies.hauler(12).map(type=>({type,hits:100}));
 w.h.Game.time=21;model.reconcile(w.colony(),w.record,w.mem);
 w.home.room.storage.store.energy=w.record.budget.reserveFloor+1300+3250;
 assert.equal(f.remaining,2500);
 const quote=model.quote(w.home.room,w.record,w.mem,w.op);
 assert.equal(quote.cost,1300);assert.equal(quote.constraint,null);
 return {...w,model,other,f,miner,hauler};
}

test('a constrained pledge holds its prior balance or a larger live bill until reconciliation',()=>{
 const w=partiallyStaffedStartup(),{model,other,f,miner,hauler}=w;
 w.op.grossIncome=1;
 assert.equal(w.request(),null);assert.equal(f.remaining,2500);
 delete w.h.Game.creeps[miner.name];delete w.h.Game.creeps[hauler.name];
 assert.equal(w.request(),null);assert.equal(f.remaining,3250);
 w.h.Game.time=25;model.reconcile(w.colony(),w.record,w.mem);
 assert.equal(w.record.investment,undefined);assert.equal(w.request()?.sourceId,other.sourceId);
});

for(const refresh of [false,true])test((refresh?'a newly failed path refresh':'a previously invalid physical route')+' retains its pledge until cancellation',()=>{
 const w=partiallyStaffedStartup();
 let searches=0;
 if(refresh){
  assert.ok(w.model.eligibleRoute(w.op,w.mem));
  w.h.Game.time=119;w.other.checked=119;
  w.h.load('movement.remote').distance=()=>{searches++;return null;};
 }else w.op.routeValid=false;
 const request=w.request();
 assert.equal(searches,refresh?1:0);
 assert.deepEqual({held:w.f.remaining,requestedSource:request?.sourceId ?? null},
  {held:2500,requestedSource:null});
 w.update(w.h.Game.time);
 assert.equal(w.op.routeValid,false);assert.equal(w.record.investment,undefined);
 assert.equal(w.request()?.sourceId,w.other.sourceId);
});

test('a physically invalid route still protects a larger outstanding crew bill',()=>{
 const w=partiallyStaffedStartup();
 w.op.routeValid=false;
 delete w.h.Game.creeps[w.miner.name];delete w.h.Game.creeps[w.hauler.name];
 // The old pledge plus the competing startup would fit exactly.
 w.home.room.storage.store.energy=w.record.budget.reserveFloor+2500+3250;
 assert.equal(w.request(),null);assert.equal(w.f.remaining,3250);
 assert.equal(w.f.advanced,19);
});

test('a valid route releases surplus funding without extending a stalled investment deadline',()=>{
 const w=partiallyStaffedStartup();
 // The routes were checked recently, but the last funding progress was at tick 19.
 w.h.Game.time=1519;
 w.f.checked=w.op.checked=w.other.checked=1518;
 for(const op of [w.op,w.other])w.mem.intel[op.room].lastSeen=1518;
 assert.equal(w.request()?.sourceId,w.other.sourceId);
 assert.equal(w.f.remaining,1300);assert.equal(w.f.advanced,19);assert.equal(w.f.checked,1518);
 w.h.Game.time++;
 w.model.reconcile(w.colony(),w.record,w.mem);
 assert.equal(w.record.investment,undefined);assert.equal(w.op.retiring,true);
});

function pledgedRoomReservation(){
 const w=sharedStartups();
 w.other.delivered=500;
 w.home.room.storage.store.energy=w.record.budget.reserveFloor+1300;
 // Both sources have their miner and hauler. The startup holds the only missing body.
 const request=w.request();
 assert.equal(request?.role,'reserver');assert.equal(request.sourceId,w.op.sourceId);
 assert.equal(w.record.investment.remaining,1300);assert.equal(w.record.investment.reservation,1300);
 return w;
}

for(const failure of ['saved path','path refresh','interruption'])test('promoted reserver protects the startup pledge across reset: '+failure,()=>{
 const w=pledgedRoomReservation();
 if(failure==='saved path')w.op.routeValid=false;
 if(failure==='path refresh'){w.h.Game.time=119;w.other.checked=119;}
 if(failure==='interruption'){w.op.reason='STALE_INTEL';w.record.investment.decision='ROUTE_INTERRUPTED';}
 w.h.reset();
 const rec=w.recordNow(),bank=w.home.room.storage.store;
 let searches=0;
 w.h.load('movement.remote').distance=()=>{searches++;return null;};
 for(let i=0;i<2;i++){
  const req=w.request();
  assert.deepEqual([req?.sourceId,rec.investment.remaining,rec.investment.reservation],[undefined,1300,1300]);
 }
 assert.equal(searches,failure==='path refresh'?1:0);
 bank.energy+=1299;assert.equal(w.request(),null);
 bank.energy++;
 const funded=w.request();assert.equal(funded?.role,'reserver');assert.equal(funded.sourceId,w.other.sourceId);
 if(failure!=='interruption'){
  bank.energy-=1300;
  w.update(w.h.Game.time);
  assert.equal(rec.investment,undefined);
  assert.equal(w.request()?.sourceId,w.other.sourceId);
 }
});

for(const funding of ['peer reserver','other source','peer hauler','legacy aggregate','queued pickup'])
 test('promoted reserver checks who owns the extra 1300 energy: '+funding,()=>{
 const w=pledgedRoomReservation(),rec=w.record;
 w.op.routeValid=false;
 w.home.room.storage.store.energy+=1300;
 if(funding==='queued pickup')rec.industry={haul:{from:'bank',to:'terminal',resource:'energy',amount:1300}};
 else {
  rec.replacementReserve=1300;
  if(funding!=='legacy aggregate'){
   const id=funding==='other source'?w.op.sourceId:w.other.sourceId;
   rec.replacementProvisions={[id]:{remoteMiner:0,remoteHauler:funding==='peer hauler'?1300:0,reserver:funding==='peer hauler'?0:1300}};
  }
 }
 const req=w.request();
 if(funding==='peer reserver'){assert.equal(req?.role,'reserver');assert.equal(req.sourceId,w.other.sourceId);}
 else assert.equal(req,null);
 assert.equal(rec.investment.remaining,1300);
});

for(const useProvision of [false,true])test('promoted reserver accounts only one accepted spawn across retries and reset, own provision '+useProvision,()=>{
 const w=pledgedRoomReservation(),rec=w.record;
 w.op.routeValid=false;
 w.h.addWorker(w.home.room,'local1');w.h.addWorker(w.home.room,'local2');
 w.h.load('economy.production').request=()=>null;
 const spawn=()=>w.h.load('economy.spawn').run(w.colony(),w.h.Memory.enclave,w.recordNow());
 spawn();assert.equal(w.home.spawn.calls.length,0);
 w.home.room.storage.store.energy+=1300;
 if(useProvision){
  rec.replacementReserve=1300;
  rec.replacementProvisions={[w.other.sourceId]:{remoteMiner:0,remoteHauler:0,reserver:1300}};
 }
 w.home.spawn.result=-6;spawn();
 const calls=w.home.spawn.calls;assert.equal(calls.length,1);
 assert.equal(calls[0].opts.memory.sourceId,w.other.sourceId);assert.equal(calls[0].opts.memory.role,'reserver');
 assert.equal(w.other.spawnEnergy,0);assert.equal(rec.pendingRemote,undefined);
 assert.equal(rec.replacementReserve,useProvision?1300:0);assert.equal(rec.investment.remaining,1300);
 w.home.spawn.result=0;spawn();spawn();
 assert.equal(calls.length,2);assert.equal(w.other.spawnEnergy,1300);
 assert.equal(rec.pendingRemote.name,calls[1].name);assert.equal(rec.replacementReserve,0);
 if(useProvision)assert.equal(rec.replacementProvisions[w.other.sourceId].reserver,0);
 w.h.reset();assert.equal(w.request(),null);
 const restored=w.recordNow();
 assert.equal(restored.investment.remaining,1300);assert.equal(restored.investment.reservation,1300);
 const peer=restored.expansion.remotes.find(op=>op.sourceId===w.other.sourceId);
 const arrived=w.role(restored.pendingRemote.name,'reserver',peer);arrived.spawning=true;
 w.h.load('economy.investment').reconcile(w.colony(),restored,w.h.Memory.enclave);
 assert.equal(restored.investment,undefined);assert.equal(restored.pendingRemote,undefined);
 assert.equal(w.request(),null);assert.equal(peer.spawnEnergy,1300);
});

test('a replacement provision cannot reuse cash already backing the failed startup',()=>{
 const w=pledgedRoomReservation();
 w.op.routeValid=false;
 w.record.replacementReserve=1300;
 w.record.replacementProvisions={[w.other.sourceId]:{remoteMiner:0,remoteHauler:0,reserver:1300}};
 assert.equal(w.request(),null);
 delete w.home.room.storage;
 assert.equal(w.request(),null);assert.equal(w.record.investment.remaining,1300);
});

test('an unfunded direct owner yields to the productive alternate with the sampled reserver provision',()=>{
 const w=fundedStartup(true),first=addPeer(w,false);
 const second={...first,sourceId:w.mem.intel[first.room].sources.find(s=>s.id!==first.sourceId).id};
 w.record.expansion.remotes.push(second);
 staffSource(w,first);staffSource(w,second);
 w.op.routeValid=false;
 const owner=w.h.load('economy.investment').reservationOwner(w.record,first,w.mem);
 const alternate=owner===first.sourceId?second:first;
 w.record.replacementReserve=1300;
 w.record.replacementProvisions={[alternate.sourceId]:{remoteMiner:0,remoteHauler:0,reserver:1300}};
 w.home.room.storage.store.energy=w.record.budget.reserveFloor+3250+1300;
 for(let i=0;i<2;i++){
  const request=w.request();
  assert.equal(request?.role,'reserver');assert.equal(request.sourceId,alternate.sourceId);
  assert.equal(w.record.investment.remaining,3250);
  w.record.expansion.remotes.reverse();
 }
});

test('an undisputed productive owner keeps its ordinary replacement at a low bank balance',()=>{
 const w=sharedStartups();
 delete w.record.investment;
 w.other.delivered=500;
 w.home.room.storage.store.energy=w.record.budget.reserveFloor-1;
 const req=w.request();assert.equal(req?.role,'reserver');assert.equal(req.sourceId,w.other.sourceId);
});

for(const saved of [0,500])test('a fully funded replacement provision remains usable with startup savings of '+saved,()=>{
 const w=sharedStartups(),rec=w.record;
 w.other.delivered=500;
 rec.replacementReserve=1300;
 rec.replacementProvisions={[w.other.sourceId]:{remoteMiner:0,remoteHauler:0,reserver:1300}};
 const bank=w.home.room.storage.store;
 bank.energy=rec.budget.reserveFloor+1300+saved;
 // The senior replacement has 1,300. Additional energy backs the startup.
 w.request();
 assert.equal(rec.investment.remaining,1300);assert.equal(rec.investment.gap,1300-saved);
 w.op.routeValid=false;
 bank.energy--;assert.equal(w.request(),null);
 bank.energy++;
 const req=w.request();assert.equal(req?.role,'reserver');assert.equal(req.sourceId,w.other.sourceId);
 assert.equal(rec.investment.remaining,1300);assert.equal(rec.investment.gap,1300-saved);
});

test('committed remote purchases protect a delayed spawn refill and release only observed replenishment',()=>{
 const w=fundedStartup();w.h.addWorker(w.home.room,'local1');w.h.addWorker(w.home.room,'local2');
 w.record.budget.reserveFloor=50000; // Same RCL5 floor the real main loop computes.
 w.home.room.storage.store.energy=w.record.budget.reserveFloor+3250;
 const run=()=>{w.h.load('economy.production').request=()=>null;
  w.h.load('economy.spawn').run(w.colony(),w.h.Memory.enclave,w.recordNow());};
 const spendable=()=>w.h.load('industry.stock').spendable(w.recordNow(),w.home.room);
 w.home.spawn.result=-6;run();assert.equal(spendable(),0);
 w.home.spawn.result=0;run();assert.equal(w.record.investment.remaining,2050);assert.equal(spendable(),0);
 w.h.reset();w.home.room.energyAvailable=600;w.home.spawn.spawning={name:'remote'};
 const tick=t=>{w.h.Game.time=t;w.h.load('main').loop();};
 tick(21);assert.equal(spendable(),0);
 w.home.room.energyAvailable=1100;tick(22);assert.equal(spendable(),500);
 w.home.room.energyAvailable=1800;tick(23);assert.equal(spendable(),1200);
});
