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
