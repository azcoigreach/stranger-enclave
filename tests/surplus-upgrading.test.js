'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {world}=require('./fixtures/surplus-upgrading');

for(const level of [6,7])test('RCL'+level+' requires sustained settled receipts and contracts after two poor windows',()=>{
  for(const supply of [{remote:9},{incoming:8},{expenses:{groundIn:12000}}]){
    const w=world(level),base=w.plan().workerWork;
    assert.equal(base,16);
    assert.equal(w.window(supply),base);
    w.h.reset();
    assert.ok(w.window(supply)>base);
    const supported=w.plan().workerWork;
    assert.equal(w.window(),supported);
    w.h.reset();
    assert.equal(w.plan().workerWork,supported);
    assert.equal(w.window(),base);
  }
});

test('unsettled imports, market purchases, windfalls and unpaid expenses cannot expand staffing',()=>{
  for(const input of [{},{remote:1},{incoming:8,expenses:{buildEnergy:6000,repairEnergy:3000,towerEnergy:3000}},
    {expenses:{purchased:50000,externalIn:50000}},{incoming:8,delta:-5000},{incoming:8,spent:5}]){
    const w=world(),base=w.plan().workerWork;
    Object.assign(w.record(),{supply:{funded:30000},industry:{shipment:{amount:50000}}});
    w.window(input);assert.equal(w.window(input),base);
  }
  const w=world(),base=w.plan().workerWork;
  w.window({incoming:10});assert.equal(w.window(),base);
  w.window({remote:10});assert.equal(w.window({incoming:10}),base);
});

test('RCL8 caps ordinary work and the final spawn fills only the remaining deficit',()=>{
  const w=world(8);
  w.window({remote:9});assert.equal(w.window({remote:9}),15);
  assert.equal(w.request(),null);
  const c=w.h.Game.creeps.w4;
  c.body=c.body.slice(0,3);
  assert.deepEqual(Array.from(w.request().body),['work','carry','move','work','carry','move']);
});

test('capacity, savings, active commitments and recovery constrain only optional work',()=>{
  const w=world(),r=w.record(),base=w.plan().workerWork;
  w.window({remote:10});w.window({remote:10});
  assert.equal(w.plan().workerWork,17);
  const bank=w.room.storage;
  for(const [target,key,value] of [[r,'exportDemand',2],[r,'forwardReserve',600],[r.budget,'reserveRecovery',2],
    [r.budget,'spending',3],[r.budget,'measuredSpawnLoad',0.799],[r,'industryProject',{requiredStorage:50000}]]){
    const saved=target[key];target[key]=value;
    assert.ok(w.plan().workerWork<=base,key);
    target[key]=saved;
  }
  w.objects[w.h.constants.FIND_HOSTILE_CREEPS]=[{}];
  assert.equal(w.plan().workerWork,base);
  w.objects[w.h.constants.FIND_HOSTILE_CREEPS]=[];
  w.controller.ticksToDowngrade=100;
  assert.equal(w.plan().workerWork,base);
  w.controller.ticksToDowngrade=100000;
  bank.store.energy=99999;
  assert.equal(w.plan().workerWork,4);
  w.objects[w.h.constants.FIND_MY_CONSTRUCTION_SITES]=[{id:'extension',structureType:'extension',pos:w.room.getPositionAt(12,15)}];
  assert.equal(w.plan().workerWork,base);
});

test('an inaccessible controller cannot attract an additional crew or block local replacements',()=>{
  const w=world(),base=w.plan().workerWork;
  w.room.getTerrain=()=>({get:(x,y)=>Math.max(Math.abs(x-10),Math.abs(y-10))<=3?1:0});
  w.window({remote:10});assert.equal(w.window({remote:10}),base);
  assert.equal(w.h.load('economy.stations').layout(w.snapshot()).positions.length,0);
  assert.equal(w.request()?.role,'bootstrap');
});

test('one window cannot be reused across a reset or a gap to justify new workers',()=>{
  const w=world(),base=w.plan().workerWork;
  w.window({incoming:9});w.h.reset();
  assert.equal(w.plan().workerWork,base);
  w.h.Game.time+=2;
  assert.equal(w.plan().workerWork,base);
  assert.equal(w.window({incoming:9}),base);
});

test('optional controller labor cannot create new remote mining pressure',()=>{
  const demand=extra=>{
    const w=world(),r=w.record();
    w.worker(5,1+extra);
    r.staffing={localWorkerWork:16,requiredWorkerWork:16+extra,workerWork:16+extra};
    r.economy={lastWindow:{ticks:300,harvested:6000,upgradeEnergy:300*(16+extra),workSpent:900}};
    w.h.load('economy.budget').update(w.snapshot(),r);
    return r.budget.remoteDemand;
  };
  assert.equal(demand(2),demand(0));
});

test('settled exports and existing crew costs are paid once even with a flat storage trend',()=>{
  const w=world();
  const steady={incoming:8,spent:17,delta:0,expenses:{terminalOut:3000}};
  w.worker(5,2);
  w.window(steady);
  assert.equal(w.window(steady),17);
  assert.equal(w.window(steady),17);
});

test('a settled export larger than the operating surplus prevents additional hiring',()=>{
  const w=world(),base=w.plan().workerWork;
  const input={incoming:8,expenses:{groundOut:13500}};
  w.window(input);
  assert.equal(w.window(input),base);
});
