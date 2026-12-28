'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {harness, store} = require('./harness');

function world() {
  const h = harness();
  const a = h.addRoom('W5N1', {level: 6}), b = h.addRoom('W6N1', {level: 3});
  a.room.storage = {store: store(1500, 10000)};
  const m = h.load('core.memory').initialize();
  for (const {room} of [a, b]) m.colonies[room.name] = {};
  m.colonies[a.room.name].budget = {reserveFloor: 1000};
  m.colonies[a.room.name].growth = {extra: 200};
  const cs = [a, b].map(({room}) => h.load('colony.snapshot').create(room));
  const report = () => h.load('reporting.console').economyReport();
  const sample = (planning = false, cpu = {}) => h.load('reporting.observation').record(cs, h.Memory.enclave, planning, cpu);
  return {h, a, b, m, cs, sample, report};
}

test('settled ground, terminal and purchased energy have distinct endpoints across a reset', () => {
  const {h,a,b,m,cs,sample,report} = world();
  h.Game.market = {incomingTransactions: [], outgoingTransactions: [], calcTransactionCost: () => 4};
  const carrier = h.addWorker(b.room,'shuttle');
  Object.assign(carrier.memory,{role:'reliefCarrier',home:a.room.name,targetRoom:b.room.name});
  const miner = h.addWorker(a.room,'miner');
  sample();
  h.reset(); h.Game.time = 2;
  const transfer = {transactionId:'shipment',from:a.room.name,to:b.room.name,time:1,amount:60,resourceType:'energy'};
  h.Game.market.incomingTransactions = [transfer, {from:'W1N1',to:b.room.name,time:1,
    amount:70,resourceType:'energy',order:{type:'sell',price:2}}];
  h.Game.market.outgoingTransactions = [transfer];
  b.room.getEventLog = () => [{objectId:carrier.id,event:12,data:{resourceType:'energy',amount:30}}];
  a.room.getEventLog = () => [
    {objectId:miner.id,event:5,data:{amount:15,targetId:cs[0].sources[0].id}},
    {objectId:miner.id,event:5,data:{amount:10,targetId:'mineral'}},
    {objectId:'foreign',event:5,data:{amount:30,targetId:cs[0].sources[0].id}},
    {objectId:miner.id,event:9,data:{energySpent:3}},
    {objectId:miner.id,event:7,data:{amount:500,energySpent:5}},
    {objectId:miner.id,event:4,data:{amount:6}}
  ];
  a.room.storage.store.energy -= 20;
  sample(true); sample(true);
  const {block,rooms} = report();
  assert.equal(rooms[a.room.name].terminalOut,60); assert.equal(rooms[b.room.name].terminalIn,60);
  assert.equal(rooms[a.room.name].groundOut,30); assert.equal(rooms[b.room.name].groundIn,30);
  assert.equal(block.purchased,70); assert.equal(block.purchaseCredits,140);
  assert.equal(h.load('reporting.console').roomReport(a.room.name).production.localSources[cs[0].sources[0].id],15);
  assert.equal(h.load('reporting.console').status().economy.production,15);
  assert.equal(block.production,15); assert.equal(block.spending,22);
  assert.equal(block.surplus,63);
  assert.equal(rooms[a.room.name].surplus,-93); assert.equal(rooms[b.room.name].surplus,156);
  assert.equal(block.storageDelta,-20); assert.equal(rooms[a.room.name].stockAboveTarget,280);
  assert.equal(rooms[b.room.name].storageChangePerTick,null);
  assert.equal(report().performance.regional.ticks,1); assert.equal(report().performance.ordinary.ticks,1);
});

test('one shared reserver is charged once, idle routes retain their costs, and windows survive resets', () => {
  const {h,a,m,sample,report} = world(), home=a.room.name, target='W4N1';
  const ops=['wet','dry'].map(sourceId=>({sourceId,room:target,reason:'ACTIVE',reserve:true}));
  m.colonies[home].expansion={remotes:ops,remote:ops[0]};
  const c=h.addWorker(a.room,'carrier');
  Object.assign(c.memory,{role:'remoteHauler',home,targetRoom:target,sourceId:'wet'});
  const r=h.addWorker(a.room,'reservation');
  Object.assign(r.memory,{role:'reserver',home,targetRoom:target,sourceId:'wet'});
  r.body=['claim','claim','move','move'].map(type=>({type,hits:100}));
  h.Game.time=10; sample();
  h.Game.time=11; a.spawn.spawning={name:r.name,remainingTime:11,needTime:12};
  a.room.getEventLog=()=>[{objectId:c.id,event:12,data:{resourceType:'energy',amount:200}}];
  sample(false,{[home]:{wet:2}});
  h.reset();h.Game.time=12;
  a.room.getEventLog=()=>[];a.spawn.spawning.remainingTime--;sample();
  const {block, rooms} = report(), routes=rooms[home].routes;
  assert.equal(block.reservationEnergy,1300);assert.equal(block.spending,1300);
  assert.equal(block.activeRoutes,2);assert.equal(block.productiveRoutes,1);
  assert.equal(routes.wet.reservationEnergy,650);assert.equal(routes.dry.reservationEnergy,650);
  assert.equal(routes.wet.netEnergyPerTick,-150);assert.equal(routes.dry.netEnergyPerTick,-650/3);
  assert.equal(routes.wet.spawnTicksPer1000,5);assert.equal(routes.wet.crewCpuPer1000,30);
  assert.equal(routes.dry.crewCpuPer1000,null);assert.equal(routes.dry.spawnTicksPer1000,null);
  assert.equal(block.spawnTicksPer1000,10);
  assert.equal(report().performance.ordinary.busySpawnFraction,2/6);
  h.Game.time=1500;sample();h.Game.time=1501;sample();
  assert.equal(report().from,1501);assert.equal(report().block.remoteDelivered,0);
  assert.equal(h.load('reporting.console').economyReport(true).ticks,1);
});


test('one-sided receipt history balances internal shipments and charges non-energy fees', () => {
  const {h,a,b,sample,report} = world();
  const tx={from:a.room.name,to:b.room.name,time:1,amount:50,resourceType:'energy'};
  h.Game.market={outgoingTransactions:[],incomingTransactions:[
    {...tx,transactionId:'retained'}, {...tx,transactionId:'mineral',resourceType:'H'}
  ],calcTransactionCost:()=>3};
  sample();h.Game.time++;sample();
  const {block,rooms}=report();
  assert.equal(rooms[a.room.name].terminalOut,50);assert.equal(rooms[b.room.name].terminalIn,50);
  assert.equal(block.transferFees,6);assert.equal(block.production,0);assert.equal(block.surplus,-6);
});

test('a previously built body crossing a window or observer installation is not purchased again', () => {
  const {h,a,sample,report} = world();
  const c=h.addWorker(a.room,'existing');
  a.spawn.spawning={name:c.name,needTime:9,remainingTime:4};h.Game.time=1499;
  sample(); h.Game.time++;a.spawn.spawning.remainingTime--;sample();
  h.reset();h.Game.time++;a.spawn.spawning.remainingTime--;sample();
  assert.equal(report().block.spawnEnergy,0);
  assert.equal(h.load('reporting.console').economyReport(true).block.spawnEnergy,0);
  assert.equal(report().performance.ordinary.busySpawnFraction,0.5);
});

test('a planning spike owns its following bucket change and only new listing charges enter the window', () => {
  const {h,a,m,sample,report} = world();
  const account=m.colonies[a.room.name];
  account.tradeFlows={listingFees:500};
  h.Game.cpu.bucket=8000;h.Game.cpu.getUsed=()=>12;sample();
  h.Game.time++;h.Game.cpu.bucket=8088;h.Game.cpu.getUsed=()=>150;
  account.tradeFlows.listingFees+=25;sample(true);
  h.reset();h.Game.time++;h.Game.cpu.bucket=8038;h.Game.cpu.getUsed=()=>14;sample();
  const {performance,block}=report();
  assert.equal(performance.regional.ticksOverLimit,1);assert.equal(performance.regional.peakCpu,150);
  assert.equal(performance.regional.bucketChange,-50);assert.equal(performance.ordinary.bucketChange,88);
  assert.equal(performance.ordinary.averageCpu,13);assert.equal(performance.ordinary.ticksOverLimit,0);
  assert.equal(block.bidListingCredits,25);assert.equal(block.spending,0);
});

test('market credits include mineral purchases and sales without adding their quantities to energy', () => {
  const {h,a,b,sample,report} = world();
  h.Game.time=1500; sample();
  h.reset(); h.Game.time++;
  h.Game.market={
    outgoingTransactions:[{time:1500,from:a.room.name,to:'W1N1',resourceType:'H',amount:1000,order:{type:'buy',price:200}}],
    incomingTransactions:[{time:1500,from:'W2N1',to:b.room.name,resourceType:'O',amount:40,order:{type:'sell',price:2.5}}],
    calcTransactionCost:amount => amount/10
  };
  sample(); h.reset(); sample();
  h.Game.time++; sample();
  const {rooms,block}=report();
  assert.equal(rooms[a.room.name].saleCredits,200000);
  assert.equal(rooms[b.room.name].purchaseCredits,100);
  assert.equal(block.saleCredits,200000); assert.equal(block.purchaseCredits,100);
  assert.equal(block.purchased,0); assert.equal(block.sold,0); assert.equal(block.production,0);
  assert.equal(block.marketFees,104); assert.equal(block.surplus,-104);
  assert.equal(h.load('reporting.console').economyReport(true).block.saleCredits,0);
});

test('rotation includes the closing bucket reading in the retained window exactly once', () => {
  const {h,sample,report}=world();
  h.Game.time=1499;h.Game.cpu.bucket=1000;sample();
  h.Game.time++;h.Game.cpu.bucket=900;sample(true);
  h.reset();h.Game.time++;h.Game.cpu.bucket=800;sample();sample();
  h.Game.time++;h.Game.cpu.bucket=850;sample();
  const prev=h.load('reporting.console').economyReport(true).performance, next=report().performance;
  assert.equal(prev.bucketEnd,800); assert.equal(prev.bucketMin,800);
  assert.equal(prev.ordinary.bucketChange,-100); assert.equal(prev.regional.bucketChange,-100);
  assert.equal(prev.bucketEnd-prev.bucketStart,prev.ordinary.bucketChange+prev.regional.bucketChange);
  assert.equal(prev.ordinary.bucketIntervals+prev.regional.bucketIntervals,2);
  assert.equal(next.bucketStart,800); assert.equal(next.bucketMin,800); assert.equal(next.bucketEnd,850);
  assert.equal(next.ordinary.bucketIntervals,1); assert.equal(next.ordinary.bucketChange,50);
});

test('resolved tower and link events use one tick of owned identities across reset and rotation', () => {
  const {h,a,cs,sample,report}=world(), c=cs[0];
  const tower={id:'tower',structureType:'tower',my:true}, link={id:'link',structureType:'link',my:true};
  const foreign={...tower,id:'foreign',my:false}, captured={...tower,id:'captured',my:false};
  const healer={...tower,id:'healer'};
  c.structures=[tower,healer,link,foreign,captured];
  h.Game.time=1500;sample();
  h.reset(); h.Game.time++;
  c.structures=[foreign,{...captured,my:true}];
  const {EVENT_ATTACK, EVENT_HEAL, EVENT_TRANSFER} = h.constants;
  const attack=id=>({event:EVENT_ATTACK,objectId:id,data:{}});
  a.room.getEventLog=()=>[attack(tower.id),{event:EVENT_HEAL,objectId:healer.id,data:{}},
    {event:EVENT_TRANSFER,objectId:link.id,data:{resourceType:'energy',amount:101}},
    attack(foreign.id),attack(captured.id)];
  sample(); sample();
  assert.equal(report().block.towerEnergy,20);
  assert.equal(report().block.linkLoss,4);
  h.Game.time++; a.room.getEventLog=()=>[attack(tower.id),attack(captured.id)];
  sample();
  assert.equal(report().block.towerEnergy,30); assert.equal(report().block.linkLoss,4);
  assert.equal(h.load('reporting.console').economyReport(true).block.spending,0);
});

test('a pending new spawn is charged once when its body becomes visible across reset and rotation', () => {
  const {h,a,m,sample,report}=world(), name='pending';
  m.colonies[a.room.name].expansion={remotes:[{room:'W4N1',sourceId:'wet',reason:'ACTIVE'}]};
  h.Game.time=1499; sample();
  h.Game.time++; a.spawn.spawning={name,needTime:9,remainingTime:9}; sample();
  assert.equal(report().block.spawnEnergy,0);
  h.reset(); h.Game.time++;
  const creep=h.addWorker(a.room,name);
  Object.assign(creep.memory,{role:'remoteMiner',targetRoom:'W4N1',sourceId:'wet'});
  a.spawn.spawning.remainingTime--; sample(); h.reset(); sample();
  assert.equal(report().block.spawnEnergy,200);
  assert.equal(report().rooms[a.room.name].routes.wet.crewEnergy,200);
  h.Game.time++; delete h.Game.creeps[name]; sample();
  h.Game.time++; h.Game.creeps[name]=creep; sample();
  assert.equal(report().block.spawnEnergy,200);
  assert.equal(h.load('reporting.console').economyReport(true).performance.ordinary.busySpawnTicks,1);
});

test('installing the observer during an older pending body does not charge it to the new window', () => {
  const {h,a,sample,report}=world();
  a.spawn.spawning={name:'existing',needTime:9,remainingTime:4};
  h.Game.time=1499;sample();h.reset();
  h.Game.time++;h.addWorker(a.room,'existing');a.spawn.spawning.remainingTime--;sample();
  h.Game.time++;a.spawn.spawning.remainingTime--;sample();
  assert.equal(report().block.spawnEnergy,0);
  assert.equal(h.load('reporting.console').economyReport(true).block.spawnEnergy,0);
});

test('legacy observation memory uses visible structures once and drops stale identities after a gap', () => {
  const {h,a,cs,sample,report}=world();
  cs[0].structures=[{id:'sender',my:true,structureType:'link'}];
  sample();
  delete h.Memory.enclave.observation.structures; // Existing v0.2.117 Memory.
  h.reset();h.Game.time++;
  a.room.getEventLog=()=>[{event:h.constants.EVENT_TRANSFER,objectId:'sender',data:{resourceType:'energy',amount:100}}];
  sample();sample();assert.equal(report().block.linkLoss,3);
  cs[0].structures=[];h.Game.time+=2;sample();
  assert.equal(report().from,h.Game.time); assert.equal(report().block.linkLoss,0);
});

test('a redirected remote transfer belongs to exactly one receiving room after reset and death',()=>{
  const {h,a,b,sample}=world();
  const c=h.addWorker(b.room,'stranded',50);
  Object.assign(c.memory,{role:'remoteHauler',home:a.room.name,targetRoom:'W4N1',sourceId:'ore',recoveryHub:b.room.name});
  sample();assert.equal(h.Memory.enclave.observation.current.rooms[b.room.name].routes.ore,undefined);
  delete h.Game.creeps[c.name];h.reset();h.Game.time++;
  b.room.getEventLog=()=>[{objectId:c.id,event:12,data:{resourceType:'energy',amount:42}}];
  sample();sample();
  const rows=h.Memory.enclave.observation.current.rooms;
  assert.equal(rows[b.room.name].routes.ore.delivered,42);
  assert.equal(rows[a.room.name].routes.ore,undefined);
});
