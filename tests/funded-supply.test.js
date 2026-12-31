'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,position,store}=require('./harness');

function network(available=1100){
  const h=harness();
  const rooms=['E47S19','E46S19','E47S18'].map(name=>h.addRoom(name,{level:6}).room);
  const [home,a,b]=rooms,m=h.load('core.memory').initialize();
  h.Game.map.describeExits=n=>n===home.name?{1:b.name,7:a.name,3:'E48S19'}:{3:home.name};
  h.Game.market={calcTransactionCost:n=>Math.ceil(n/10),incomingTransactions:[]};
  h.Game.time=100;
  for(const r of rooms){
    const energy=r===home?50000+available:49000;
    r.energyCapacityAvailable=1300;
    const bank=(id,amount)=>({id:id+r.name,pos:position(20,21,r.name),room:r,my:true,isActive:()=>true,store:store(amount,300000)});
    r.storage=bank('s',energy);
    r.terminal=bank('t',0);
    m.colonies[r.name]={budget:{reserveFloor:50000},growth:{balance:0,extra:0,frontier:Number(r===home),
      exportable:Math.max(0,energy-50000),importNeed:Math.max(0,50000-energy)},
      industry:{stock:{energy},transit:{},demand:{}}};
  }
  const rec=r=>h.Memory.enclave.colonies[r.name];
  const snapshots=()=>rooms.map(r=>h.load('colony.snapshot').create(r));
  const assign=(reverse=false,reservations=new Map())=>h.load('economy.growth').assign(
    reverse?snapshots().reverse():snapshots(),h.Memory.enclave,reservations);
  return {h,home,a,b,rec,snapshots,assign};
}

test('two buyers share one fee-inclusive budget and rotate at the next pass after reset',()=>{
  for(const reverse of [false,true]){
    const {h,home,a,b,rec,assign}=network();
    assign(reverse);
    assert.equal([a,b].filter(r=>rec(r).supplyHome).length,1);
    assert.equal(rec(a).supplyHome,home.name);
    assert.equal(rec(a).supply.funded,1000);
    assert.equal(rec(a).supply.fee,100);
    assert.equal(rec(b).supply.unmet,1000);
    assert.equal(rec(home).exportDemand,1100/1500);
    h.reset();h.Game.time+=100;assign(!reverse);
    assert.equal(rec(b).supplyHome,home.name);
    assert.equal(rec(a).supply.unmet,1000);
  }
});

test('partial funding protects startup, replacement and local pickup commitments',()=>{
  const {home,a,b,rec,assign}=network(2000);
  rec(home).investment={remaining:900};rec(home).replacementReserve=350;
  assign(false,new Map([['pickup:'+home.storage.id,200]]));
  assert.equal(rec(home).exportDemand,550/1500);
  assert.equal(rec(a).supply.funded,500);
  assert.equal(rec(a).supply.unmet,500);
  assert.equal(rec(b).supply.unmet,1000);
});

test('an accepted terminal load covers need without booking a receipt twice',()=>{
  const {h,home,a,b,rec,assign}=network(1100);
  rec(home).industry.shipment={resource:'energy',destination:a.name,amount:1000,fee:100,tick:h.Game.time};
  assign();
  assert.equal(rec(home).exportDemand,0);
  assert.equal(rec(a).supply.inbound,1000);
  assert.equal(rec(a).supply.unmet,0);
  assert.equal(rec(b).supply.unmet,1000);
  assert.equal(rec(a).tradeFlows,undefined);
});

test('ground assignments honor an interrupted route and the surviving donor floor',()=>{
  const {h,home,a,b,rec,assign}=network(1000);
  delete home.terminal;
  h.load('defense.movement').path=(from,to)=>to.roomName===a.name?null:[to];
  assign();
  assert.equal(rec(a).supplyHome,undefined);
  assert.equal(rec(b).supplyHome,home.name);
  home.storage.store.energy=50000;h.Game.time+=100;assign();
  assert.equal(rec(b).supplyHome,undefined);
  assert.equal(rec(home).exportDemand,0);
});

test('E47S19 keeps capital and already loaded relief out of its E46S19 quote',()=>{
  const {h,home,a,b,rec,assign}=network();
  delete home.terminal;
  home.storage.store.energy=215525;
  b.storage.store.energy=50000;
  rec(home).budget.reserveFloor=35750;
  rec(home).investment={remaining:2650};
  rec(home).replacementReserve=1300;
  rec(home).growth.exportable=179775;
  rec(home).growth.balance=2;
  a.storage.store.energy=34800;
  const carrier=h.addWorker(home,'shuttle');
  Object.assign(carrier.memory,{role:'reliefCarrier',targetRoom:a.name});
  carrier.store=store(300,300);
  rec(a).relief={worker:carrier.name,sponsor:home.name,readyAt:1};
  h.load('defense.movement').path=(from,to)=>[to];
  assign();
  assert.equal(rec(a).supplyHome,'E47S19');
  assert.equal(rec(a).supply.inbound,300);
  assert.equal(rec(a).supply.funded,14900);
  assert.equal(rec(a).supply.unmet,0);
  assert.equal(rec(home).exportPlan.available,175825);
  assert.equal(rec(home).exportPlan.committed,14900);
  assert.equal(rec(a).tradeFlows,undefined);
});

test('accepted terminal payload consumes the quote, receipt reconciles once after reset',()=>{
  const {h,home,a,b,rec,assign,snapshots}=network();
  home.storage.store.energy=50000;home.terminal.store.energy=1100;
  const sent=[];
  home.terminal.send=(...args)=>{sent.push(args);return 0;};
  assign(true);
  const run=()=>h.load('industry.terminal').run(snapshots().reverse(),h.Memory.enclave);
  run();
  assert.equal(sent.length,1);
  const [resourceType,amount,to,description]=sent[0];
  assert.deepEqual([resourceType,amount,to],['energy',1000,a.name]);
  assert.equal(rec(a).supply.remaining,0);
  assert.equal(rec(home).exportDemand,0);
  assert.equal(rec(a).tradeFlows,undefined);
  assert.equal(rec(b).supply.unmet,1000);
  h.reset();h.Game.time++;
  home.terminal.store.energy=0;a.terminal.store.energy=1000;
  h.Game.market.incomingTransactions.push({resourceType,amount,to,description,from:home.name});
  run();run();
  assert.equal(rec(home).tradeFlows.transferFees,100);
  assert.equal(rec(a).tradeFlows.energyIn,1000);
  assert.equal(rec(home).tradeFlows.energyOut,1000);
  assert.equal(home.storage.store.energy,50000);
});

test('a live relief crew keeps a viable donor and falls back after losing its route',()=>{
  const {h,home,a,b,rec,assign}=network(5000);
  for(const r of [home,a,b])delete r.terminal;
  b.storage.store.energy=51500;
  h.Game.map.describeExits=()=>({1:home.name,3:b.name,5:a.name});
  const carrier=h.addWorker(b,'assigned');
  Object.assign(carrier.memory,{role:'reliefCarrier',targetRoom:a.name});
  rec(a).relief={worker:carrier.name,sponsor:b.name,readyAt:1};
  h.load('defense.movement').path=(from,to)=>[to];
  assign();
  assert.equal(rec(a).supplyHome,b.name);
  assert.equal(rec(home).exportDemand,0);
  h.reset();h.Game.time+=100;
  h.load('defense.movement').path=(from,to)=>from.roomName===b.name?null:[to];
  assign();
  assert.equal(rec(a).supplyHome,home.name);
  assert.equal(rec(b).exportDemand,0);
  assert.equal(h.load('colony.relief').groundCapacity(b,a,h.Memory.enclave,new Map())?.amount||0,0);
});

test('liquid stock covers a measured loss before exports, including across a reset',()=>{
  const {h,home,a,b,rec,assign}=network(2600);
  rec(home).growth.balance=-1;
  assign();
  assert.equal(rec(home).exportPlan.available,1100);
  assert.equal(rec(a).supply.funded,1000);
  assert.equal(rec(b).supply.unmet,1000);
  h.reset();h.Game.time+=100;
  h.Game.map.hasTerminalConnection=()=>false;
  assign();
  assert.equal(rec(home).exportDemand,0);
  assert.equal(rec(a).supply.reason,'NO_ROUTE');
});

test('a local delivery to storage offsets only that receiver’s request',()=>{
  const {a,b,rec,assign}=network();
  assign(false,new Map([[a.storage.id,1000]]));
  assert.equal(rec(a).supply.inbound,1000);
  assert.equal(rec(a).supply.funded,0);
  assert.equal(rec(b).supply.funded,1000);
});

test('a funded pre-storage load cannot spend another child’s share or a startup reserve',()=>{
  const {h,home,a,b,rec,assign}=network(1550);
  delete home.terminal;
  rec(home).investment={remaining:950};
  for(const r of [a,b]){
    delete r.storage;delete r.terminal;
    rec(r).growth.importNeed=600;
    const c=h.addWorker(r,'builder'+r.name);
    c.store=store(0,600);
  }
  h.load('defense.movement').path=(from,to)=>[to];
  assign(true);
  assert.equal(rec(home).forwardReserve,600);
  assert.equal(rec(a).forwardCash,600);
  assert.equal(rec(b).forwardCash,0);
  const capacity=r=>h.load('colony.relief').groundCapacity(home,r,h.Memory.enclave,new Map())?.amount||0;
  assert.equal(capacity(a),600);
  assert.equal(capacity(b),0);
  h.reset();h.Game.time+=100;
  h.load('defense.movement').path=(from,to)=>[to];
  assign();
  assert.equal(capacity(b),600);
  assert.equal(capacity(a),0);
});

test('two 1,200 requests share 2,000 at one hub before ground dispatch',()=>{
  const {h,home,a,b,rec,assign}=network(2000);
  delete home.terminal;
  for(const room of [a,b]){
    delete room.storage;delete room.terminal;
    rec(room).growth.importNeed=1200;
    h.addWorker(room,'builder'+room.name).store=store(0,1200);
  }
  for(const reverse of [false,true]){
    if(reverse){h.reset();h.Game.time+=100;}
    h.load('defense.movement').path=(from,to)=>[to];
    assign(reverse);
    // importTarget includes each earlier child's share as soon as it is funded.
    assert.deepEqual([rec(a).forwardCash,rec(b).forwardCash],[1200,800]);
    assert.equal(rec(home).forwardReserve,2000);
    assert.equal(rec(home).forwardNeed,400);
    assert.equal(rec(home).exportPlan.available,0);
    const capacity=room=>h.load('colony.relief').groundCapacity(home,room,h.Memory.enclave,new Map()).amount;
    assert.deepEqual([capacity(a),capacity(b)],[1200,800]);
  }
});

test('a sub-threshold request cannot tie up the only available donor',()=>{
  const {a,b,rec,assign}=network();
  a.storage.store.energy=49500;
  assign();
  assert.equal(rec(a).supply.funded,0);
  assert.equal(rec(a).supply.reason,'DELIVERY_THRESHOLD');
  assert.equal(rec(b).supply.funded,1000);
});

test('a disconnected terminal and returning relief do not cover a shortfall',()=>{
  const {h,home,a,b,rec,assign}=network();
  const carrier=h.addWorker(home,'returning');
  Object.assign(carrier.memory,{role:'reliefCarrier',targetRoom:a.name,reliefReturning:true});
  carrier.store=store(300,300);
  rec(a).relief={worker:carrier.name,sponsor:home.name,readyAt:1};
  h.Game.map.hasTerminalConnection=(from,to)=>to!==a.name;
  assign();
  assert.equal(rec(a).supply.inbound,0);
  assert.equal(rec(a).supply.reason,'NO_ROUTE');
  assert.equal(rec(b).supply.funded,1000);
});

test('a settled ground load funds both interior workers without new remote surveys',()=>{
  const {h,home,a,b,rec,assign,snapshots}=network(1000);
  delete home.terminal;
  b.storage.store.energy=50000;
  const m=h.Memory.enclave;
  h.load('defense.movement').path=(from,to)=>[to];
  h.load('defense.movement').safe=()=>true;
  const carrier=h.addWorker(home,'courier');
  carrier.store=store(0,300);carrier.pos=home.storage.pos;
  Object.assign(carrier.memory,{role:'reliefCarrier',targetRoom:a.name});
  rec(a).relief={worker:carrier.name,sponsor:home.name,readyAt:1};
  assign();
  const run=()=>h.load('colony.relief').haul(carrier,m,new Map());
  run();
  const pickup=carrier.calls.at(-1);
  assert.equal(pickup.action,'withdraw');
  assert.equal(pickup.amount,300);
  assert.equal(rec(a).supply.remaining,700);
  home.storage.store.energy-=pickup.amount;
  carrier.store.energy=pickup.amount;carrier.room=a;carrier.pos=a.storage.pos;
  h.Game.time++;
  const snap=()=>snapshots().find(c=>c.room===a);
  h.load('economy.growth').update(snap(),rec(a),m);
  run();
  const delivery=carrier.calls.at(-1);
  assert.equal(delivery.action,'transfer');assert.equal(delivery.amount,300);
  h.Game.time++;carrier.store.energy=0;a.storage.store.energy+=delivery.amount;
  a.getEventLog=()=>[{event:h.constants.EVENT_TRANSFER,objectId:carrier.id,
    data:{resourceType:'energy',amount:delivery.amount,targetId:a.storage.id}}];
  h.load('economy.growth').update(snap(),rec(a),m);
  assert.equal(rec(a).tradeFlows.groundIn,300);
  assert.equal(rec(home).tradeFlows.groundOut,300);
  assert.equal(home.storage.store.energy,50700);
  // Isolate the two consumer decisions with a resolved 50-energy local refill each.
  const site={id:'tower',structureType:'tower',pos:position(12,10,a.name),progress:0};
  const find=a.find;
  a.find=kind=>kind===h.constants.FIND_MY_CONSTRUCTION_SITES?[site]:find(kind);
  a.getEventLog=()=>[];a.controller.progress=0;
  const workers=['first','second'].map(name=>{
    a.storage.store.energy-=50;
    const c=h.addWorker(a,name,50);c.pos=position(11,10,a.name);
    c.build=target=>{assert.equal(target,site);target.progress+=5;c.store.energy-=5;return 0;};
    c.upgradeController=target=>{assert.equal(target,a.controller);target.progress++;c.store.energy--;return 0;};
    return c;
  });
  for(let i=0;i<10;i++){
    h.Game.time++;
    const colony=snap();
    h.load('operations.remote').update(colony,m,rec(a));
    for(const worker of workers)h.load('economy.worker').run(worker,colony,m.block,new Map());
    assert.equal(rec(a).expansion.capacityReason,'IMPORT_FROM_FRONTIER');
    assert.equal(rec(a).expansion.surveyedAt,undefined);
  }
  assert.equal(a.controller.progress,10);
  assert.equal(site.progress,50);
});

test('a full receiving terminal can clear space without a funded send and recover after reset',()=>{
  const {h,home,a,b,rec,assign,snapshots}=network();
  home.storage.store.energy=50000;home.terminal.store.energy=1100;
  b.storage.store.energy=50000;
  a.terminal.store.H=300000;
  a.terminal.store.getFreeCapacity=function(){return 300000-this.H-this.energy;};
  const sent=[];
  home.terminal.send=(...args)=>{sent.push(args);return 0;};
  const run=()=>h.load('industry.terminal').run(snapshots(),h.Memory.enclave);
  assign();run();
  assert.equal(rec(a).supply.funded,0);
  assert.equal(sent.length,0);
  const move=rec(a).industry.haul;
  assert.ok(move);
  assert.deepEqual([move.from,move.to,move.resource,move.amount],[a.terminal.id,a.storage.id,'H',1000]);
  a.terminal.store.H-=move.amount;
  delete rec(a).industry.haul;
  h.reset();h.Game.time+=100;
  assign(true);run();
  assert.equal(sent.length,1);
  assert.deepEqual(sent[0].slice(0,3),['energy',1000,a.name]);
});

test('an unfunded last leg can request a refill without tying up the hub’s own money',()=>{
  const {h,home,a,b,rec,assign}=network(0);
  delete a.storage;delete a.terminal;
  rec(a).growth.importNeed=1200;
  h.addWorker(a,'builder').store=store(0,600);
  b.storage.store.energy=55000;
  for(const [free,funded] of [[0,0],[200,200],[1200,1200],[-100,0]]){
    h.reset();h.Game.time+=100;
    home.storage.store.energy=50000+free;
    h.load('defense.movement').path=(from,to)=>[to];
    assign(true);
    const hub=rec(home);
    assert.equal(rec(a).forwardCash,funded);
    assert.equal(hub.forwardReserve,funded);
    assert.equal(h.load('economy.growth').importTarget(hub),50000+funded);
    assert.equal(hub.forwardNeed,1200-funded);
    assert.equal(hub.supply?.funded||0,1200-free);
    assert.equal(h.load('industry.terminal').reliefRequest(home,hub,false,0)?.missing||0,1200-free);
  }
});

test('two partially funded buyers retain age and alternate the larger allocation across resets',()=>{
  for(const reverse of [true,false]){
    const {h,a,b,rec,assign}=network(1650);
    for(const r of [a,b]){
      r.storage.store.energy=48000;
      r.terminal.store=store(0,1000);
    }
    for(let i=0;i<4;i++){
      if(i){h.reset();h.Game.time+=100;}
      assign(reverse!==!!(i%2));
      const plans=[rec(a).supply,rec(b).supply];
      assert.deepEqual(plans.map(p=>p.funded),i%2?[500,1000]:[1000,500]);
      assert.deepEqual(plans.map(p=>p.since),[100,100]);
    }
  }
});

test('a repeated partial allocation cannot displace an equally old unfunded buyer',()=>{
  const {h,a,b,rec,assign}=network(550);
  for(let i=0;i<4;i++){
    if(i){h.reset();h.Game.time+=100;}
    assign(!!(i%2));
    assert.deepEqual([rec(a).supply.funded,rec(b).supply.funded],i%2?[0,500]:[500,0]);
    assert.deepEqual([rec(a).supply.since,rec(b).supply.since],[100,100]);
  }
});
