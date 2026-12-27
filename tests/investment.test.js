'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./harness');

test('a full replacement window measures recurring surplus and excludes market receipts and overlapping export commitments',()=>{
  const h=harness(),fund=h.load('economy.funding');
  const row=(local,inbound)=>({ticks:1500,storageIntervals:1500,storageDelta:-3000,routes:{a:{delivered:6000,crewEnergy:1500}},
    flows:{localHarvest:local,purchased:100000,terminalIn:inbound,terminalOut:1500,externalOut:0,sold:0,spawnEnergy:4500,upgradeEnergy:3000,repairEnergy:750,
      transferFees:750,buildEnergy:0,towerEnergy:0,linkLoss:0,marketFees:0,groundIn:0,groundOut:0}});
  const ledger={previous:{rooms:{A:row(15000,0)}},current:{rooms:{A:row(15000,45000)}}};
  const rates=fund.observe(ledger,'A');
  const forecast=fund.forecast(rates,100000,250000,0,2);
  assert.equal(forecast.desired,30);
  assert.equal(forecast.sustainable,6);
  assert.equal(forecast.eta,25000);
  assert.equal(forecast.trend,-2);
  assert.equal(forecast.deficit,0);
  const deficit=fund.forecast(rates,100000,250000,2000,10);
  assert.equal(deficit.sustainable,0);assert.equal(deficit.eta,null);assert.equal(deficit.deficit,2);
  assert.equal(fund.forecast(null,100000,250000,0,0).surplus,null);
});

test('industry, claims, campaigns, bridge, forwarding and one mine have disjoint funding',()=>{
  const h=harness(),fund=h.load('economy.funding');
  const rec={budget:{reserveFloor:103000,baseFloor:100000},claimReserve:2000,campaignReserve:1000,forwardReserve:600,
    incomeBridge:{amount:900},industryProject:{requiredStorage:107000},investment:{remaining:2500},replacementReserve:750};
  assert.equal(fund.protectedCash(rec),111750);
  assert.equal(fund.protectedCash(rec,'industry'),107750);
  assert.equal(fund.protectedCash(rec,'startup'),109250);
  const room={storage:{store:{energy:112050},id:'bank'}};
  assert.equal(h.load('industry.stock').spendable(rec,room,new Map([['pickup:bank',100]])),200);
});

test('RCL4 through RCL8 preserve emergency floors as available investment crosses zero',()=>{
  for(const [level,floor] of [[4,20000],[5,50000],[6,100000],[7,150000],[8,200000]]){
    const h=harness(),{room}=h.addRoom('W5N1',{level});
    room.storage={my:true,id:'bank',store:{energy:0,getUsedCapacity(){return this.energy;}}};
    const mem=h.load('core.memory').initialize(),rec=mem.colonies[room.name]={claimReserve:1500,campaignReserve:500,incomeBridge:{amount:250}};
    const colony=h.load('colony.snapshot').create(room);
    for(const delta of [-100,0,400,1000]){
      room.storage.store.energy=floor+2250+delta;
      h.load('economy.budget').update(colony,rec);
      assert.equal(rec.budget.baseFloor,floor);
      assert.equal(rec.budget.reserveFloor,floor+2000);
      const p=h.load('economy.investment').progress(room,rec,1000);
      assert.equal(p.available,Math.max(0,delta));assert.equal(p.gap,1000-p.available);
      assert.equal(p.eta,delta===1000 ? 0 : null);
    }
  }
});

test('a queued industry transfer and independent local pickup cannot both fund a remote crew',()=>{
  const h=harness(),{room}=h.addRoom('W5N1');room.storage={id:'bank',store:{energy:13000}};
  const rec={budget:{reserveFloor:10000},industry:{haul:{from:'bank',to:'terminal',resource:'energy',amount:900}}};
  const carrier=h.addWorker(room,'courier',200);carrier.memory.role='industryHauler';
  carrier.memory.industryJob={...rec.industry.haul};
  const progress=h.load('economy.investment').progress(room,rec,2000,new Map([['pickup:bank',500]]));
  assert.equal(progress.available,1800);assert.equal(progress.gap,200);
});

test('a scheduled project retains its funded cash while a junior mine saves the balance',()=>{
  const h=harness(),rec={budget:{reserveFloor:10000},industryProject:{cost:2000,requiredStorage:12000},
    investment:{remaining:2650}},room={storage:{id:'bank',store:{energy:12300}}};
  assert.equal(h.load('industry.stock').spendable(rec,room,undefined,'industry'),2000);
  assert.ok(h.load('industry.stock').spendable(rec,room)<0);
});

test('construction converts the industry pledge into remaining progress without reserving the site twice',()=>{
  const h=harness(),fund=h.load('economy.funding'),rec={budget:{reserveFloor:10000,industryBacklog:1200},
    industryProject:{requiredStorage:13000,cost:3000},investment:{remaining:2500}};
  assert.equal(fund.project(rec),3000);
  assert.equal(fund.protectedCash(rec,'construction',13500),12300);
  delete rec.industryProject;assert.equal(fund.project(rec),1200);
  assert.equal(fund.protectedCash(rec,'construction',11700),10500);
});

test('abundant measured surplus can recover a small strategic gap sooner than the planning horizon',()=>{
  const model=harness().load('economy.funding');
  const rates={balance:12,imports:0,exports:2,trend:9};
  const p=model.forecast(rates,249000,250000,0,0);
  assert.equal(p.desired,0.2);assert.equal(p.planned,0.2);
  assert.equal(p.sustainable,10);assert.equal(p.eta,100);
});

test('confirmed recurring imports survive rotation until the next independent sample is available',()=>{
  const h=harness(),model=h.load('economy.funding');
  const flows={localHarvest:0,spawnEnergy:0,upgradeEnergy:0,buildEnergy:0,repairEnergy:0,towerEnergy:0,linkLoss:0,
    transferFees:0,marketFees:0,groundIn:0,groundOut:0,terminalIn:6000,terminalOut:0,externalOut:0,sold:0};
  const row={flows,ticks:1500,routes:{},storageDelta:0,storageIntervals:1500};
  const previous={from:1501,to:3000,rooms:{A:row}},current={from:3001,to:3001,rooms:{A:{...row,ticks:1}}};
  const old={tick:2990,rates:{balance:0,exports:0,imports:3,trend:0}};
  assert.equal(model.observe({previous,current},'A',old).imports,3);
  assert.equal(model.observe({previous,current},'A').imports,0);
  current.rooms.A={...row,ticks:300,flows:{...flows,terminalIn:0}};
  assert.equal(model.observe({previous,current},'A',old).imports,0);
});

test('a routed 1200 forwarding commitment can draw its own energy above the development buffer',()=>{
 const h=harness(),target=h.load('economy.growth').target;
 const rec={budget:{reserveFloor:100000},growth:{extra:2000},forwardReserve:1200,investment:{remaining:2650}};
 assert.equal(target(rec,103200),102000);
 assert.equal(target(rec,105850),104650);
});
