'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {harness, store} = require('./harness');

function fixture(level = 6, count = 2) {
  const h = harness(), home = 'W5N3', target = 'W6N3';
  const {room, objects} = h.addRoom(home,{level});
  objects[h.constants.FIND_SOURCES].length = count;
  room.energyCapacityAvailable = 1800;
  const storage = energy => ({my:true,store:store(energy,1000000),isActive:()=>true});
  room.storage = storage(300000);
  h.Game.time = 1200;
  h.Game.market = {calcTransactionCost:()=>1};
  h.Game.map.describeExits = name => name === home ? {7:target} : {3:home};
  const m = h.load('core.memory').initialize();
  const sources = room.find(h.constants.FIND_SOURCES);
  const info = {kind:'controller',lastSeen:1200,sources:[{id:'mine',capacity:1500,slots:[{x:23,y:25}]}]};
  m.intel[target] = info;
  const record = m.colonies[home] = {level,lastSeen:1200,capacity:1800,
    miningSources:Object.fromEntries(sources.map(s=>[s.id,{slots:1}])),
    budget:{reserveFloor:100000,reserveTarget:250000,remoteTarget:2,measuredSpawnLoad:0},
    expansion:{surveyedAt:1200,ranking:[{sourceId:'mine',room:target,travel:40,reason:'ELIGIBLE'}]}};
  const flows = {localHarvest:count*10000,spawnEnergy:1000,upgradeEnergy:1500,buildEnergy:0,repairEnergy:0,towerEnergy:0,
    linkLoss:0,transferFees:0,marketFees:0};
  const row = {flows,ticks:1000,routes:{},localSources:{},lastSeen:1200};
  m.observation = {current:{version:'test',from:201,to:1200,ticks:1000,ordinary:{ticks:1000},regional:{ticks:0},rooms:{[home]:row}}};
  const policy = () => h.load('reporting.console').roomReport(home).policy;
  return {h,m,home,target,room,record,info,flows,row,policy,storage};
}

test('soft targets anticipate development with full reserves at RCL1–8 and distinguish useful mature demand', () => {
  for (let level=1;level<=8;level++) {
    const {record,policy} = fixture(level);
    if(level===8) record.exportDemand=6;
    const p=policy();
    assert.equal(p.rclSourceObjective, [0,0,1,2,3,4,5,6][level-1]);
    assert.equal(p.desiredRemoteSources,level===8 ? 7 : p.rclSourceObjective);
    if(level>=3) assert.ok(p.incomeShortfall>0);
    assert.equal(p.reserveRecovery,0);
  }
  const f=fixture(8);
  assert.equal(f.policy().desiredRemoteSources,0);
  assert.equal(f.policy().recommendedAction,'MAINTAIN');
  f.room.storage.store.energy=f.record.budget.reserveTarget-1;
  assert.equal(f.policy().desiredRemoteSources,0);
  f.room.storage.store.energy=f.record.budget.reserveTarget;
  f.record.industryProject={type:'lab',requiredStorage:250000};
  assert.equal(f.policy().desiredRemoteSources,6);
});

test('a missing or inaccessible home source raises source equivalents without fabricating local income', () => {
  const two=fixture(4), one=fixture(4,1);
  assert.equal(two.policy().desiredRemoteSources,2);
  assert.equal(one.policy().desiredRemoteSources,4);
  const id=two.room.find(two.h.constants.FIND_SOURCES)[1].id;
  two.record.routes={[id]:{reachable:false,tick:1200}};
  two.flows.localHarvest=10000;
  assert.equal(two.policy().reachableLocalIncome,10);
  assert.equal(two.policy().actualLocalProduction,10);
  assert.equal(two.policy().desiredRemoteSources,4);
});

test('startup, interrupted delivery, sustained loss and recovery keep forecasts independent of receipts', () => {
  const {record,row,policy}=fixture();
  const op={room:'W6N3',sourceId:'mine',reason:'ACTIVE',reserve:true,travel:40,carry:18,checked:1199,
    delivered:0,spawnEnergy:0,deliverySample:{tick:1199,rate:-1}};
  record.expansion.remotes=[op];
  assert.equal(policy().actualRemoteProduction,0);
  assert.equal(policy().projectedRemoteIncome,6);
  assert.equal(policy().recommendedAction,'OBSERVE_STARTUP');
  row.routes.mine={room:op.room,delivered:8000,crewEnergy:1000,reservationEnergy:1000};
  row.flows.spawnEnergy=3000;
  op.deliverySample={tick:1199,rate:0}; op.lastProductive={tick:700,rate:8};
  assert.equal(policy().observedRemoteNet,6);
  assert.equal(policy().projectedRemoteIncome,6);
  assert.equal(policy().operatingExpenses,2.5);
  op.reason='UNSAFE_REMOTE';
  assert.equal(policy().projectedRemoteIncome,0);
  assert.equal(policy().recommendedAction,'RESTORE_ROUTE');
  op.reason='ACTIVE'; op.deliverySample.rate=8;
  assert.equal(policy().projectedRemoteIncome,6);
  row.routes.mine.delivered=0; delete op.lastProductive; op.deliverySample.rate=0;
  assert.ok(policy().projectedRemoteIncome<=0);
  assert.equal(policy().recommendedAction,'RESTORE_ROUTE');
});

test('reserve recovery, cash, spawn capacity and pre-storage affordability are independent of demand', () => {
  const {record,room,policy}=fixture(3);
  assert.equal(policy().affordableRemoteSources,1);
  room.storage.store.energy=99900;
  assert.ok(policy().reserveRecovery>0);
  assert.equal(policy().affordableRemoteSources,0);
  assert.equal(policy().limitingConstraint,'STARTUP_FUNDS');
  delete room.storage; delete record.budget; room.energyCapacityAvailable=800;
  assert.equal(policy().reserveRecovery,0);
  assert.equal(policy().affordableRemoteSources,1);
  assert.ok(policy().sourceEquivalentYield>0 && policy().sourceEquivalentYield<5);
  room.energyCapacityAvailable=550;
  assert.equal(policy().affordableRemoteSources,0);
});

test('territory and imports distinguish inaccessible, unknown, sponsored, and hub frontier rooms', () => {
  const {h,m,record,info,home,target,room,policy,storage}=fixture();
  record.exportDemand=4; record.forwardReserve=600;
  assert.ok(policy().roles.includes('frontier') && policy().roles.includes('distributionHub'));
  assert.equal(policy().committedExports,6);
  assert.equal(policy().availableIncome,11.5);
  const donor=h.addRoom('W5N4',{level:6}).room;
  room.terminal=storage(0); donor.terminal=storage(5000); donor.storage=storage(400000);
  m.colonies[donor.name]={growth:{extra:2000},budget:{reserveFloor:100000}};
  record.supplyHome=donor.name;
  m.colonies[donor.name].expansion={remote:{room:target,sourceId:'other'}};
  assert.equal(policy().recommendedAction,'REQUEST_IMPORT');
  assert.equal(policy().importSupplier,donor.name);
  delete m.colonies[donor.name].expansion;
  record.expansion.ranking[0].travel=null;
  record.expansion.ranking[0].reason='NO_ECONOMIC_ROUTE';
  assert.ok(policy().roles.includes('interior'));
  donor.storage.store.energy=0; donor.terminal.store.energy=0;
  assert.equal(policy().limitingConstraint,'NO_FUNDED_IMPORT_ROUTE');
  info.lastSeen=100; assert.equal(policy().recommendedAction,'VERIFY_ACCESS');
  h.Game.map.describeExits=()=>({});
  const before=JSON.stringify(h.Memory);
  assert.ok(h.load('reporting.console').status().policy.rooms>=1);
  const p=JSON.stringify(policy());
  h.reset();
  assert.equal(JSON.stringify(policy()),p);
  assert.equal(JSON.stringify(h.Memory),before);
  assert.equal(m.colonies[home].supplyHome,donor.name);
});

test('window rotation pools quantities, retains negative net, and never counts internal transfers as production', () => {
  const {m,home,row,flows,policy}=fixture();
  const old=JSON.parse(JSON.stringify(m.observation.current));
  m.observation.previous=old;
  const prior=old.rooms[home];
  prior.ticks=1499; prior.flows.localHarvest=14990;
  prior.flows.spawnEnergy=1200;
  prior.routes.retired={delivered:900,crewEnergy:700,reservationEnergy:500};
  row.ticks=1; flows.localHarvest=10; flows.spawnEnergy=0;
  flows.terminalIn=5000; flows.purchased=3000;
  assert.equal(policy().actualLocalProduction,10);
  assert.equal(policy().actualRemoteProduction,0.6);
  assert.equal(policy().observedRemoteNet,-0.2);
  assert.equal(policy().operatingExpenses,2);
  assert.ok(Math.abs(policy().availableIncome-7.8)<1e-10);
  assert.equal(policy().observedIncome,10.6);
});

test('two surveyed sources share a reservation and cumulatively consume startup cash and spawn capacity', () => {
  const {record,room,info,policy}=fixture();
  info.sources.push({...info.sources[0],id:'second'});
  record.expansion.ranking.push({...record.expansion.ranking[0],sourceId:'second'});
  // 18 carry pairs at 40 travel ticks: 750+1800 for each mine, one 1300 reserver.
  room.storage.store.energy=106400;
  assert.equal(policy().affordableRemoteSources,2);
  room.storage.store.energy--;
  assert.equal(policy().affordableRemoteSources,1);
  record.budget.measuredSpawnLoad=0.8;
  assert.equal(policy().affordableRemoteSources,0);
  assert.equal(policy().limitingConstraint,'SPAWN_CAPACITY');
});

test('production Memory without the observation ledger reports unavailable measurements until a window accrues', () => {
  const {m,policy}=fixture();
  delete m.observation;
  assert.equal(policy().actualLocalProduction,null);
  assert.equal(policy().observedIncome,null);
  assert.equal(policy().availableIncome,null);
  assert.equal(policy().incomeShortfall,null);
  assert.equal(policy().recommendedAction,'OBSERVE');
});

test('enclosed import advice needs free receiving capacity after already committed arrivals', () => {
  const {h,m,room,record,info,storage,policy}=fixture();
  h.Game.market={calcTransactionCost:()=>1};
  info.npc=true;
  const remote=h.addRoom('W4N3',{level:6}).room;
  remote.terminal=storage(500); remote.storage=storage(200000);
  room.terminal={...storage(0),store:store(990,1000)};
  const donor=m.colonies[remote.name]={budget:{reserveFloor:100000},industry:{shipment:{destination:room.name,amount:10}}};
  record.supplyHome=remote.name;
  assert.equal(policy().importSupplier,null);
  delete donor.industry.shipment;
  assert.equal(policy().importSupplier,remote.name);
  remote.storage.store.energy=100000; remote.terminal.store.energy=1;
  assert.equal(policy().importSupplier,null);
});

test('a temporary interruption preserves source sizing while excluding the suspended forecast from income', () => {
  const {record,row,policy}=fixture();
  const op={room:'W6N3',sourceId:'mine',reason:'ACTIVE',reserve:true,travel:40,carry:18,checked:1199,
    delivered:9000,spawnEnergy:1000,deliverySample:{tick:1199,rate:9},lastProductive:{tick:1199,rate:9}};
  record.expansion.remotes=[op];row.routes.mine={delivered:9000,crewEnergy:1000,reservationEnergy:0};
  const active=policy();
  op.reason='UNSAFE_REMOTE';
  const interrupted=policy();
  assert.equal(interrupted.projectedRemoteIncome,0);
  assert.equal(interrupted.desiredRemoteSources,active.desiredRemoteSources);
  assert.equal(interrupted.recommendedAction,'RESTORE_ROUTE');
  op.reason='ACTIVE';
  assert.equal(policy().desiredRemoteSources,active.desiredRemoteSources);
});

test('a late delivery crossing the economic cutoff does not replace a measured yield with the startup estimate', () => {
  const {record,row,policy}=fixture();
  const op={room:'W6N3',sourceId:'mine',reason:'ACTIVE',reserve:true,travel:40,carry:18,checked:1199,
    delivered:4000,spawnEnergy:2000,deliverySample:{tick:1199,rate:8},lastProductive:{tick:1199,rate:8}};
  record.expansion.remotes=[op];
  const ledger=row.routes.mine={delivered:4005,crewEnergy:1000,reservationEnergy:1000};
  row.flows.spawnEnergy=3000;
  const before=policy();
  ledger.delivered-=10;
  const after=policy();
  assert.ok(Math.abs(before.sourceEquivalentYield-after.sourceEquivalentYield)<0.02);
  assert.ok(Math.abs(before.desiredRemoteSources-after.desiredRemoteSources)<=1);
  assert.equal(before.recommendedAction,after.recommendedAction);
});
