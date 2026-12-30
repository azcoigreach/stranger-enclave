'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness,store,position}=require('./harness');
function world(){
 const h=harness(),a=h.addRoom('W3N3',{level:5}),b=h.addRoom('W2N3');
 b.controller.my=false;delete b.controller.owner;delete h.Game.spawns[b.spawn.name];
 const m=h.load('core.memory').initialize();h.Game.gcl={level:2};
 const setup=home=>{
   home.room.energyCapacityAvailable=800;
   home.room.storage={my:true,isActive:()=>true,store:store(90000,1000000)};
   home.objects[h.constants.FIND_STRUCTURES].push({my:true,structureType:'tower',isActive:()=>true,store:store(1000)});
   m.colonies[home.room.name]={staffing:{minerWork:5,haulCarry:5}};
   m.intel[home.room.name]={lastSeen:1,kind:'owned',owner:'test',exits:[b.room.name]};
 };setup(a);
 m.intel[b.room.name]={lastSeen:1,kind:'controller',controller:{x:10,y:10},claimSurvey:{tick:1,site:{x:20,y:20}}};
 m.claimRanking={rooms:[{name:b.room.name,status:'eligible'}],resurvey:[],tick:1};
 h.context.PathFinder.search=()=>({incomplete:false,path:[a.spawn.pos],cost:1});
 return {h,a,b,m,setup,api:()=>h.load('expansion.mission'),update:()=>h.load('expansion.mission').update(h.Memory.enclave)};
}
test('GCL and storage funding gates release exactly one mission across reset and engine rejection',()=>{
 const w=world(),{h,a,b,m}=w;const bank=a.room.storage;delete a.room.storage;w.update();
 assert.equal(m.claimDecision.reason,'NEED_STORAGE');a.room.storage=bank;h.Game.time+=25;
 bank.store.energy=49999;w.update();assert.equal(m.claimDecision.shortfall,1);
 bank.store.energy++;h.Game.time+=25;w.update();const id=m.claimMission.id;h.reset();h.context.PathFinder.search=()=>({incomplete:false,path:[a.spawn.pos]});w.update();
 const mem=h.Memory.enclave;assert.equal(mem.claimMission.id,id);const c=h.addWorker(b.room,'claim');
 mem.claimMission.claimer=c.name;mem.claimMission.phase='travel';c.pos=position(10,11,b.room.name);c.owner={username:'test'};c.claimController=()=>-15;
 w.api().run(c,mem);assert.equal(mem.claimMission,undefined);assert.equal(mem.colonies[a.room.name].claimReserve,0);
 h.Game.time+=200;w.update();assert.equal(mem.claimMission,undefined);h.Game.gcl.level++;w.update();assert.ok(mem.claimMission);
});
test('competing sponsors select one stable commitment and loss of route or home safety releases it',()=>{
 for(const hazard of ['route','attack']){
   const w=world();w.setup(w.h.addRoom('W3N2',{level:5}));w.h.Game.gcl.level=3;w.update();
   const m=w.m.claimMission;assert.equal(m.home,'W3N2');assert.equal(w.m.colonies.W3N3.claimReserve,undefined);
   if(hazard==='route')w.m.intel[w.b.room.name].unsafeUntil=500;
   else w.h.Game.rooms[m.home].find=k=>k===w.h.constants.FIND_HOSTILE_CREEPS?[{}]:[];
   w.update();assert.equal(w.m.claimMission,undefined);assert.equal(w.m.colonies[m.home].claimReserve,0);
 }
});

test('a surveyed room across an impassable entry cannot acquire a funding commitment',()=>{
 const w=world();w.h.context.PathFinder.search=()=>({incomplete:true,path:[],cost:0});
 w.update();assert.equal(w.m.claimMission,undefined);assert.equal(w.m.claimDecision.reason,'ROUTE_OR_SURVEY');
});

test('a claim cannot spend the operating bridge needed by its former mine sponsor',()=>{
  const w=world(),{a,b,m}=w,r=m.colonies[a.room.name];
  r.growth={balance:0,target:50000,local:10,remoteNet:5,spending:15,extra:0};
  r.expansion={remotes:[{room:b.room.name,reason:'ACTIVE',travel:20,carry:5,reserve:false,deliverySample:{rate:6,tick:1}}]};
  a.room.storage.store.energy=50000;w.update();
  assert.equal(m.claimMission,undefined);assert.equal(m.claimDecision.reason,'REMOTE_INCOME_BRIDGE');
  a.room.storage.store.energy=65000;w.h.Game.time+=25;w.update();
  assert.ok(m.claimMission);assert.ok(r.incomeBridge.amount>0);
  w.h.reset();w.api().release(w.h.Memory.enclave,'ROUTE_LOST');
  assert.equal(w.h.Memory.enclave.colonies[a.room.name].incomeBridge,undefined);
});

test('income pledged to an interior room cannot also replace the mine displaced by a claim',()=>{
  const w=world(),{a,b,m}=w,origin=m.colonies[a.room.name];
  origin.growth={balance:6,extra:0};origin.exportDemand=6;
  origin.expansion={remotes:[{room:b.room.name,reason:'ACTIVE',travel:20,carry:5,reserve:false,deliverySample:{rate:6}}]};
  a.room.storage.store.energy=50000;
  assert.equal(w.api().assess(m,a.room.name,b.room.name).reason,'REMOTE_INCOME_BRIDGE');
  delete origin.exportDemand;
  assert.equal(w.api().assess(m,a.room.name,b.room.name).reason,'FUNDED');
});

test('a lost former sponsor with stale mine memory cannot hold a funded claim across reset',()=>{
 const {h,a,b,m,api,update}=world(),former=h.addRoom('W2N4',{level:5});
 m.colonies[former.room.name]={expansion:{remotes:[{room:b.room.name,reason:'ACTIVE',
   travel:20,carry:5,reserve:false,deliverySample:{rate:6}}]}};
 m.intel[former.room.name]={lastSeen:1,kind:'owned',owner:'test'};
 const assess=()=>api().assess(h.Memory.enclave,a.room.name,b.room.name).reason;
 assert.equal(assess(),'WAIT_REMOTE_INCOME_WINDOW');
 former.controller.my=false;delete former.controller.owner;
 assert.equal(assess(),'FUNDED');
 delete h.Game.rooms[former.room.name];delete h.Game.spawns[former.spawn.name];h.reset();
 h.context.PathFinder.search=()=>({incomplete:false,path:[a.spawn.pos]});
 update();
 assert.ok(h.Memory.enclave.colonies[former.room.name].expansion.remotes.length);
 assert.equal(h.Memory.enclave.claimMission?.target,b.room.name);
});

test('unfunded imports remain available to the market without blocking either claim sponsor',()=>{
 const {h,a,b,m,setup,api}=world(),other=h.addRoom('W2N4',{level:5}),inside=h.addRoom('W3N4',{level:6});
 setup(other);
 const exits={[a.room.name]:{1:inside.room.name,3:b.room.name},[other.room.name]:{5:b.room.name,7:inside.room.name},
   [inside.room.name]:{5:a.room.name,3:other.room.name}};
 h.Game.map.describeExits=n=>exits[n] || {};
 for(const {room} of [a,other]){
   room.storage.store.energy=51000;
   Object.assign(m.colonies[room.name],{budget:{reserveFloor:50000},growth:{balance:0,frontier:1,extra:1000,exportable:0}});
 }
 const dest=inside.room;
 dest.storage={my:true,isActive:()=>true,store:store(92500,1000000)};
 dest.terminal={my:true,room:dest,id:'term',isActive:()=>true,store:store(0,300000)};
 m.colonies[dest.name]={budget:{reserveFloor:100000},growth:{balance:0,extra:0,frontier:0,importNeed:7500}};
 const colonies=[a,other,inside].map(c=>h.load('colony.snapshot').create(c.room));
 h.load('defense.movement').path=()=>[inside.spawn.pos];
 const assess=c=>api().assess(m,c.room.name,b.room.name);
 const assign=()=>h.load('economy.growth').assign(colonies,m);
 const calls=[];
 Object.assign(h.context,{ORDER_BUY:'buy',ORDER_SELL:'sell'});
 h.Game.market={credits:2000000,orders:{},incomingTransactions:[],outgoingTransactions:[],getAllOrders:()=>[],
   getHistory:()=>['02','01'].map(date=>({date,volume:100,avgPrice:130})),createOrder:o=>{calls.push(o);return 0;}};
 h.Game.time=100;
 assert.equal(assess(other).reason,'FUNDED');
 assign();
 assert.deepEqual([m.colonies[dest.name].supplyHome,m.colonies[other.room.name].exportDemand,
   assess(other).reason,assess(other).shortfall],[undefined,0,'FUNDED',0]);
 assert.equal(m.colonies[dest.name].supply.unmet,7500);
 assert.equal(m.colonies[other.room.name].unfundedDemand,5);
 assert.equal(assess(a).reason,'FUNDED');
 h.Game.gcl.level=4;
 const decision=JSON.parse(JSON.stringify(m));api().update(decision);
 // Both remain funded. The ordinary deterministic tiebreak selects W2N4.
 assert.equal(decision.claimMission?.home,other.room.name);
 assert.equal(decision.claimMission?.target,b.room.name);
 h.load('industry.market').run(colonies,m,new Map());
 assert.equal(calls[0]?.roomName,dest.name);assert.equal(calls[0]?.totalAmount,5000);
 // A physical import clears the shortage on the next allocation pass.
 dest.terminal.store.energy=7500;h.Game.time=200;assign();
 assert.equal(m.colonies[other.room.name].exportDemand,0);
 assert.equal(assess(other).reason,'FUNDED');
});

test('saving for an unfunded mine cannot revoke an already funded claim',()=>{
  const w=world(),bank=w.a.room.storage,rec=w.m.colonies[w.a.room.name];
  bank.store.energy=50000;w.update();const id=w.m.claimMission.id;
  rec.investment={remaining:2650,available:0};
  w.update();assert.equal(w.m.claimMission?.id,id);
  bank.store.energy--;w.update();assert.equal(w.m.claimMission,undefined);
});

for(const owner of ['sponsor','former mine sponsor'])test('claim admission protects unpaid storage legs of the '+owner,()=>{
 const {h,a,b,m,setup,api}=world(),donor=owner==='sponsor'?a:h.addRoom('W3N2',{level:6});
 if(donor!==a)setup(donor);
 const room=donor.room,record=m.colonies[room.name];
 room.controller.level=6;room.storage.id='bank';room.energyAvailable=200;
 Object.assign(record,{budget:{reserveFloor:100000},growth:{balance:0,extra:2000},
   investment:{remaining:2050},spawnRefill:{bank:'bank',amount:600,tick:h.Game.time,pool:200}});
 const assess=()=>api().assess(h.Memory.enclave,a.room.name,b.room.name);
 let allocation=api().provision();
 if(donor!==a){
   record.expansion={remotes:[{room:b.room.name,reason:'ACTIVE',travel:20,carry:5,reserve:false,deliverySample:{rate:6,tick:1}}]};
   allocation=Math.ceil(h.load('economy.growth').displaced(record,b.room.name)*1500);
   assert.ok(allocation>0);
 }
 room.storage.store.energy=100000+2000+2050+allocation;
 const reason=donor===a?'RESERVE_SHORTFALL':'REMOTE_INCOME_BRIDGE';
 assert.equal(assess().reason,reason);assert.equal(assess().shortfall,600);
 h.reset();h.context.PathFinder.search=()=>({incomplete:false,path:[a.spawn.pos]});
 const live=h.Memory.enclave.colonies[room.name];
 const refill=amount=>{room.energyAvailable+=amount;h.Game.time++;h.load('economy.investment').reconcileRefill(live,room);};
 refill(200);assert.equal(assess().shortfall,400);
 refill(400);assert.equal(assess().reason,'FUNDED');
 live.industry={haul:{from:'bank',to:'terminal',resource:'energy',amount:75}};
 assert.equal(assess().reason,reason);assert.equal(assess().shortfall,75);
 room.storage.store.energy+=75;assert.equal(assess().reason,'FUNDED');
});

test('a continuing claim keeps its priority over junior capital and still covers an unpaid refill',()=>{
 const {h,a,b,m,api,update}=world();
 update();assert.ok(m.claimMission);
 const r=m.colonies[a.room.name];r.investment={remaining:2650};
 a.room.storage.store.energy=50000;
 const assess=()=>api().assess(m,a.room.name,b.room.name);
 assert.equal(assess().reason,'FUNDED');
 r.spawnRefill={bank:'bank',amount:600,tick:h.Game.time,pool:200};
 assert.equal(assess().shortfall,600);
 a.room.storage.store.energy+=600;assert.equal(assess().reason,'FUNDED');
});
