'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,position,store}=require('./harness');

test('regional targets fund upgrades, building and a bounded last ground leg from a single hub',()=>{
  const h=harness(),rooms=['W5N1','W6N1','W7N1'].map(n=>h.addRoom(n,{level:6}));
  const [front,inside,edge]=rooms.map(x=>x.room);
  h.Game.market={calcTransactionCost:n=>Math.ceil(n/10),incomingTransactions:[]};
  const exits={[front.name]:{3:inside.name,7:'W4N1'},[inside.name]:{7:front.name,3:edge.name},[edge.name]:{7:inside.name}};
  h.Game.map.describeExits=n=>exits[n];
  const m=h.load('core.memory').initialize(),api=h.load('economy.growth');
  for(const room of [front,inside]){
    room.energyCapacityAvailable=1300;
    room.storage={my:true,isActive:()=>true,store:store(room===front?140000:100100,1000000)};
    room.terminal={my:true,isActive:()=>true,store:store(0,300000)};
  }
  const snapshots=rooms.map(({room})=>h.load('colony.snapshot').create(room));
  h.load('defense.movement').path=()=>[position(25,25,edge.name)];
  const update=()=>snapshots.forEach(c=>api.update(c,m.colonies[c.room.name],m));
  for(const {room} of rooms)m.colonies[room.name]={economy:{lastWindow:{ticks:300,harvested:room===edge?300:3000,
    workSpent:900,upgradeEnergy:900}},budget:room.storage?{reserveFloor:100000}:undefined};
  m.colonies[front.name].industryProject={requiredStorage:125000};
  h.Game.time=100;update();api.assign(snapshots,m);update();
  assert.equal(m.colonies[edge.name].groundHub,inside.name);
  assert.equal(m.colonies[inside.name].forwardReserve,0);
  assert.equal(m.colonies[inside.name].forwardNeed,1200);
  assert.equal(m.colonies[edge.name].forwardCash,0);
  // The hub has 100,100 against its own 103,100 target. Request the last leg upstream.
  assert.equal(api.importTarget(m.colonies[inside.name]),103100);
  assert.equal(m.colonies[inside.name].supply.funded,4200);
  assert.equal(m.colonies[inside.name].supplyHome,front.name);
  assert.ok(m.colonies[front.name].exportDemand>0);
  assert.equal(m.colonies[front.name].growth.exportable,15000);
  assert.equal(m.colonies[front.name].growth.target,125000);
  assert.equal(m.colonies[inside.name].growth.frontier,0);
  assert.equal(m.colonies[edge.name].growth.balance,-5);
  h.reset();const restored=h.Memory.enclave;
  h.Game.time=200;h.load('defense.movement').path=()=>[position(25,25,edge.name)];h.load('economy.growth').assign(snapshots,restored);
  assert.equal(restored.colonies[inside.name].forwardReserve,0);
  assert.equal(restored.colonies[inside.name].forwardNeed,1200);
  assert.equal(restored.colonies[edge.name].forwardCash,0);
  const courier=h.addWorker(inside,'inTransit',0);
  Object.assign(courier.memory,{role:'reliefCarrier',targetRoom:edge.name});
  courier.store=store(600,600);
  restored.colonies[edge.name].relief={worker:courier.name,sponsor:inside.name,readyAt:1};
  h.Game.time=300;h.load('economy.growth').assign(snapshots,restored);
  assert.equal(restored.colonies[inside.name].forwardReserve,0);
  assert.equal(restored.colonies[inside.name].forwardNeed,600);
  assert.equal(restored.colonies[edge.name].forwardCash,0);
  courier.store.energy=0;
  restored.colonies[inside.name].investment={remaining:2650};
  // Even a stale reservation from an earlier pass cannot take the new investment's cash.
  restored.colonies[inside.name].forwardReserve=1200;
  h.Game.time=400;h.load('economy.growth').assign(snapshots,restored);
  assert.equal(restored.colonies[inside.name].forwardReserve,0,'replanning cannot redraw a spent load from the mine');
});

test('pre-storage aid uses free receiver capacity and records energy only after a resolved transfer',()=>{
  const {h,home,remote,observe,reset}=require('./defense-fixture').world();
  const mem=h.Memory.enclave,n=remote.room.name,donor=mem.colonies[home.room.name];
  const bank=home.room.storage;bank.room=home.room;bank.isActive=()=>true;bank.store.energy=55000;
  donor.budget={reserveFloor:50000};donor.growth={extra:4000};
  remote.controller.my=true;remote.controller.owner={username:'test'};
  h.Game.spawns[remote.spawn.name]=remote.spawn;
  const consumer=h.addWorker(remote.room,'builder',0);consumer.memory.role='bootstrap';consumer.pos=position(10,10,n);
  donor.forwardReserve=350;
  const child=mem.colonies[n]={growth:{importNeed:350},groundHub:home.room.name,forwardCash:350,relief:{worker:'shuttle',sponsor:home.room.name,readyAt:1}};
  const c=h.addWorker(home.room,'shuttle');Object.assign(c.memory,{role:'reliefCarrier',targetRoom:n});c.pos=bank.pos;
  h.Game.time=25;observe();
  h.load('colony.relief').haul(c,mem,new Map());
  assert.equal(c.calls.at(-1).target,bank);assert.equal(c.calls.at(-1).amount,50);
  assert.equal(child.forwardCash,300);assert.equal(donor.forwardReserve,300);
  const snap=h.load('colony.snapshot').create(remote.room);
  h.load('economy.growth').update(snap,child,mem);
  assert.equal(child.tradeFlows,undefined);
  reset();h.Game.time++;const m=h.Memory.enclave;
  remote.room.getEventLog=()=>[{event:12,objectId:c.id,data:{targetId:consumer.id,resourceType:'energy',amount:37}}];
  h.load('economy.growth').update(snap,m.colonies[n],m);
  assert.equal(m.colonies[n].tradeFlows.groundIn,37);assert.equal(m.colonies[home.room.name].tradeFlows.groundOut,37);
  c.room=remote.room;c.pos=consumer.pos;c.store.energy=50;c.calls=[];
  h.load('colony.relief').haul(c,m,new Map([[consumer.id,20]]));
  assert.equal(c.calls.at(-1).target,consumer);assert.equal(c.calls.at(-1).amount,30);
});

test('sustained remote unloading in a developed RCL3 room places one reachable controller buffer',()=>{
  const h=harness(),{room,spawn,controller,objects}=h.addRoom('W5N1',{level:3});
  room.energyCapacityAvailable=800;
  for(let i=0;i<10;i++)objects[h.constants.FIND_STRUCTURES].push({structureType:'extension',my:true,pos:position(10+i,10,room.name)});
  objects[h.constants.FIND_STRUCTURES].push({structureType:'tower',my:true,pos:position(12,12,room.name)});
  const c=h.load('colony.snapshot').create(room),op={room:'W6N1',reason:'ACTIVE',grossIncome:5,deliverySample:{rate:2},lastActivity:{unloading:0}};
  const r={expansion:{remotes:[op]}};const run=()=>h.load('planning.bootstrap').run(c,r,()=>true);
  run();assert.equal(room.siteCalls.some(s=>s.type==='container'),false);
  op.lastActivity.unloading=350;run();
  const buffer=room.siteCalls.find(s=>s.type==='container');
  assert.ok(buffer);assert.ok(controller.pos.getRangeTo(buffer)<=2);
  assert.ok(h.load('planning.bootstrap').preservesAccess(c,buffer.x,buffer.y));
  assert.notEqual(spawn.pos.getRangeTo(buffer),0);
});

test('an open energy bid is withdrawn if delivered prices fall, while player orders remain available',()=>{
  const {harness}=require('./harness'),h=harness(),{room,controller}=h.addRoom('W5N1',{level:6});
  Object.assign(h.constants,{ORDER_BUY:'buy',ORDER_SELL:'sell'});h.reset();h.Game.time=200;
  room.storage={isActive:()=>true,store:store(10000,1000000)};
  room.terminal={isActive:()=>true,store:store(0,300000)};
  const m={market:{bid:{room:room.name,id:'managed',price:115,tick:100,amount:5000}},colonies:{[room.name]:{budget:{reserveFloor:10000},growth:{extra:5000,balance:0}}}};
  const canceled=[];h.Game.market={credits:1e7,incomingTransactions:[],outgoingTransactions:[],
    orders:{managed:{roomName:room.name,id:'managed',type:'buy',resourceType:'energy',price:115,remainingAmount:200},
      player:{roomName:room.name,id:'player',type:'buy',resourceType:'energy',price:5,remainingAmount:1000}},
    getHistory:()=>['03','02','01'].map(date=>({date,volume:10000,avgPrice:20})),
    cancelOrder:id=>{canceled.push(id);return 0;}};
  h.load('industry.market').run([{room,controller,hostiles:[]}],m,new Map());
  assert.deepEqual(canceled,['managed']);assert.equal(m.market.bid,undefined);
});

test('after bridge funds run down, two settled coverage windows release the former mine sponsor',()=>{
  const h=harness(),{room}=h.addRoom('W5N1',{level:5});room.storage={my:true,store:store(55000,1000000)};
  const memory=h.load('core.memory').initialize(),rec=memory.colonies[room.name]={budget:{reserveFloor:50000},
    incomeBridge:{mission:'prior',amount:6000,until:500},economy:{lastWindow:{ticks:300,harvested:0,upgradeEnergy:300}}};
  const snap=h.load('colony.snapshot').create(room);
  const tick=t=>{h.Game.time=t;h.load('economy.growth').update(snap,h.Memory.enclave.colonies[room.name],h.Memory.enclave);};
  tick(200);tick(500);assert.equal(rec.incomeBridge.coveredWindows,0);
  h.load('economy.growth').flows(rec).energyIn=500;tick(800);assert.equal(rec.incomeBridge.coveredWindows,1);
  h.reset();const restored=h.Memory.enclave.colonies[room.name];
  tick(1100);assert.equal(restored.incomeBridge.coveredWindows,0);
  restored.tradeFlows.energyIn+=500;tick(1400);restored.tradeFlows.energyIn+=500;tick(1700);
  assert.equal(restored.incomeBridge,undefined);
});

test('growth charges industry crews and travelling relief carriers once to their home',()=>{
  const h=harness(),home=h.addRoom('W5N1',{level:6}).room,away=h.addRoom('W6N1').room;
  const memory=h.load('core.memory').initialize();
  for(const [role,where,owner] of [
    ['bootstrap',home,home],['industryHauler',home,home],['mineralMiner',home,home],['reliefCarrier',away,home],
    ['remoteMiner',away,home],['pioneer',away,home],['industryHauler',home,away]
  ]){
    const c=h.addWorker(where,role+owner.name);Object.assign(c.memory,{role,home:owner.name});
  }
  const record=memory.colonies[home.name]={economy:{lastWindow:{ticks:300,harvested:0,upgradeEnergy:300}}};
  const snapshot=h.load('colony.snapshot').create(home);
  h.load('economy.growth').update(snapshot,record,memory);
  assert.equal(record.growth.spending,1+4*200/1500);
});

test('a returning remote hauler refills an idle spawn before bulk unloading',()=>{
  const h=harness(),{room,spawn,objects}=h.addRoom('W5N1',{level:3});
  const worker=h.addWorker(room,'upgrader'),creep=h.addWorker(room,'collector',50);
  creep.memory.role='remoteHauler';
  const bin={id:'bin',structureType:'container',pos:worker.pos,store:store(0,2000)};
  const extension={id:'ext',structureType:'extension',my:true,pos:spawn.pos,store:store(40,50)};
  objects[h.constants.FIND_STRUCTURES].push(extension,bin);
  for(let i=0;i<4;i++)objects[h.constants.FIND_STRUCTURES].unshift({...extension,id:'full'+i,store:store(50,50)});
  room.energyAvailable=540;room.energyCapacityAvailable=550;
  const deliver=(reserved=new Map())=>{
    h.load('economy.hauler').deliver(creep,h.load('colony.snapshot').create(room),{},reserved);
    return creep.calls.at(-1).target;
  };
  assert.equal(deliver(),extension);
  objects[h.constants.FIND_STRUCTURES].pop();assert.equal(deliver(),extension); // Bulk receiver sorting also preserves the refill.
  objects[h.constants.FIND_STRUCTURES].push(bin);
  assert.equal(deliver(new Map([[extension.id,10]])),bin);
  spawn.spawning={name:'replacement'};
  assert.equal(deliver(),bin);
  spawn.spawning=null;room.energyAvailable=room.energyCapacityAvailable;
  extension.store.energy=50;assert.equal(deliver(),bin);
});

test('accepted ground pickups consume forwarding cash before another load or reset',()=>{
  const {h,home,remote,observe}=require('./defense-fixture').world(),mem=h.Memory.enclave;
  const bank=home.room.storage;Object.assign(bank,{room:home.room,isActive:()=>true});
  bank.store.energy=105850;
  Object.assign(mem.colonies[home.room.name],{budget:{reserveFloor:100000},growth:{extra:2000},investment:{remaining:2650},forwardReserve:1200});
  remote.controller.my=true;remote.controller.owner={username:'test'};
  h.Game.spawns[remote.spawn.name]=remote.spawn;
  const dest=h.addWorker(remote.room,'builder');dest.store=store(0,2400);
  mem.colonies[remote.room.name]={groundHub:home.room.name,growth:{importNeed:2400}};
  const c=h.addWorker(home.room,'shuttle');c.store=store(0,1200);
  Object.assign(c.memory,{role:'reliefCarrier',targetRoom:remote.room.name});c.pos=bank.pos;observe();
  const load=()=>h.load('colony.relief').haul(c,h.Memory.enclave,new Map());
  c.actionResults.withdraw=-6;load();assert.equal(mem.colonies[home.room.name].forwardReserve,1200);
  c.actionResults.withdraw=0;load();assert.equal(c.calls.at(-1).amount,1200);
  assert.equal(mem.colonies[home.room.name].forwardReserve,0);
  h.reset();h.Game.time++;bank.store.energy-=1200;
  const next=h.load('colony.relief').groundCapacity(home.room,remote.room,h.Memory.enclave,new Map());
  assert.equal(next?.amount || 0,0);
});
