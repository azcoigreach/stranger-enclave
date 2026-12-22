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
