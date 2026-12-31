'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {world,enemy}=require('./defense-fixture');
const {position}=require('./harness');

test('only a safe funded neighbor can supply a weak child and the worker joins it after reset',()=>{
  const {h,home,remote,observe,reset}=world();
  const name=remote.room.name;
  remote.controller.my=true;remote.controller.owner={username:'test'};
  remote.room.energyAvailable=100;
  remote.room.energyCapacityAvailable=300;
  h.Game.spawns[remote.spawn.name]=remote.spawn;
  const memory=h.Memory.enclave;
  memory.colonies[name]={economy:{lastWindow:{ticks:300,harvested:400}}};
  const record=memory.colonies[home.room.name];
  record.budget={reserveFloor:80000};
  h.Game.time=25;observe();
  const request=()=>h.load('colony.relief').request(h.load('colony.snapshot').create(home.room),h.Memory.enclave,record);
  assert.equal(request(),null);
  home.room.storage.store.energy=82000;
  assert.equal(request()?.targetRoom,name);
  const relief=h.addWorker(home.room,'relief');relief.memory.role='reliefWorker';relief.memory.targetRoom=name;
  memory.colonies[name].relief={worker:'relief',sponsor:home.room.name,readyAt:50};
  assert.equal(request(),null);
  reset();relief.room=remote.room;relief.pos=position(15,25,name);
  h.load('colony.relief').run(relief,h.Memory.enclave);
  assert.equal(relief.memory.home,name);assert.equal(relief.memory.role,'bootstrap');
  delete h.Memory.enclave.colonies[name].relief;
  h.Memory.enclave.intel[name].unsafeUntil=100;
  assert.equal(request(),null);
});

test('the terminal gets a maintained private rampart even inside a different adopted perimeter',()=>{
  const {h,home}=world(),pos=position(30,28,home.room.name);
  home.controller.level=6;home.room.terminal={my:true,structureType:'terminal',pos};
  const record={perimeter:{version:2,tiles:[]}};
  const snapshot=h.load('colony.snapshot').create(home.room);
  h.load('planning.bootstrap').run(snapshot,record,()=>true);
  assert.deepEqual(home.room.siteCalls,[{x:30,y:28,type:'rampart'}]);
  const cover={structureType:'rampart',my:true,pos,hits:6000,hitsMax:300000000};
  const policy=h.load('defense.policy');
  assert.ok(policy.goal(snapshot,record,cover)>6000);
  assert.equal(policy.recoveryTargets(snapshot,record,[cover])[0],cover);
});

test('towers and responders prioritize a ranged attacker in reach of a relay over a weak scout',()=>{
  const w=world(),{h,home}=w;
  home.objects[h.constants.FIND_STRUCTURES].push({structureType:'terminalNode',pos:position(20,23,home.room.name)});
  const attacker=enemy(w,home,['ranged_attack','move']),scout=enemy(w,home,['move'],{id:'scout'});
  assert.equal(h.load('defense.threat').targets([scout,attacker],home.room)[0],attacker);
});

test('a distributor uses imported terminal energy to refill an empty tower during a raid',()=>{
  const w=world(),{h,home}=w;
  const carrier=h.addWorker(home.room,'carrier');
  carrier.memory.role='distributor';
  home.room.storage.store.energy=0;
  home.room.terminal={id:'terminal',my:true,isActive:()=>true,pos:carrier.pos,store:require('./harness').store(500,300000)};
  const tower={id:'tower',my:true,structureType:'tower',pos:carrier.pos,store:require('./harness').store(0,1000)};
  home.objects[h.constants.FIND_STRUCTURES].push(tower);
  home.spawn.store.energy=300;
  enemy(w,home);
  const snap=h.load('colony.snapshot').create(home.room);
  const run=()=>h.load('economy.hauler').run(carrier,snap,h.Memory.enclave.block,new Map());
  run();assert.equal(carrier.calls.find(c=>c.action==='withdraw')?.target,home.room.terminal);
  carrier.store.energy=50;run();
  assert.equal(carrier.calls.find(c=>c.action==='transfer')?.target,tower);
});

test('a ground shipment preserves donor commitments and returns loaded cargo when the route closes',()=>{
  const {h,home,remote,observe,reset}=world();
  const name=remote.room.name, mem=h.Memory.enclave;
  remote.controller.my=true;remote.controller.owner={username:'test'};
  h.Game.spawns[remote.spawn.name]=remote.spawn;
  const bank=home.room.storage;
  bank.room=home.room;bank.isActive=()=>true;bank.store.H=500;
  remote.room.storage={my:true,isActive:()=>true,room:remote.room,id:'dest',pos:position(13,24,name),
    store:require('./harness').store(55000,1000000)};
  mem.colonies[name]={budget:{reserveFloor:50000},industry:{stock:{},transit:{},demand:{H:300}}};
  const record=mem.colonies[home.room.name];
  record.budget={reserveFloor:50000};record.industry={demand:{H:400}};
  h.Game.time=25;observe();
  const req=h.load('colony.relief').request(h.load('colony.snapshot').create(home.room),mem,record);
  assert.equal(req?.role,'reliefCarrier');
  const c=h.addWorker(home.room,'shuttle');c.memory.role='reliefCarrier';c.memory.targetRoom=name;c.pos=bank.pos;
  const reservations=new Map([['pickup:storage:H',70]]);
  h.load('colony.relief').haul(c,mem,reservations);
  assert.equal(c.calls.at(-1).amount,30);
  assert.equal(reservations.get('pickup:storage:H'),100);
  reset();h.Memory.enclave.intel[name].unsafeUntil=200;
  c.store.H=30;
  h.load('colony.relief').haul(c,h.Memory.enclave,new Map());
  assert.equal(c.calls.at(-1).action,'transfer');assert.equal(c.calls.at(-1).target,bank);
});

test('dead guards and relief crews leave the roster while pending and unrelated records survive',()=>{
  const {harness}=require('./harness');
  const h=harness({creeps:{old:{role:'spawnGuard'},done:{role:'reliefWorker'},
    lost:{role:'reliefCarrier'},pending:{role:'spawnGuard'},unrelated:{role:'visitor'}}});
  h.addRoom().spawn.spawning={name:'pending'};
  h.load('core.memory').initialize();
  assert.deepEqual(Object.keys(h.Memory.creeps).sort(),['pending','unrelated']);
});

function shuttleFixture(){
  const {h,home,remote,observe,reset}=world();
  const target=remote.room.name, name=home.room.name;
  remote.controller.my=true;remote.controller.owner={username:'test'};
  h.Game.spawns[remote.spawn.name]=remote.spawn;
  remote.spawn.store.energy=0;remote.objects[h.constants.FIND_STRUCTURES]=[remote.spawn];
  const bank=home.room.storage;bank.room=home.room;bank.isActive=()=>true;
  const m=h.Memory.enclave;
  m.colonies[name].budget={reserveFloor:50000,engineerWork:0};
  m.colonies[target]={growth:{importNeed:300},groundHub:name};
  const [source]=home.objects[h.constants.FIND_SOURCES];
  home.objects[h.constants.FIND_SOURCES]=[source];
  source.pos.findPathTo=goal=>Array.from({length:29},()=>({x:goal.x-1,y:goal.y}));
  function add(role,n,parts){
    const c=h.addWorker(home.room,n);
    Object.assign(c.memory,{role,sourceId:source.id});
    c.body=parts.map(type=>({type,hits:100}));
    c.store=require('./harness').store(0,c.getActiveBodyparts('carry')*50);
    return c;
  }
  add('miner','mine',[...Array(5).fill('work'),'move']);
  for(let i=0;i<3;i++)add('bootstrap','work'+i,Array(3).fill(['work','carry','move']).flat());
  add('distributor','distribution',['carry','move']);
  const primary=add('hauler','primary',Array(13).fill(['carry','move']).flat());
  const shuttle=add('reliefCarrier','shuttle',Array(6).fill(['carry','move']).flat());
  shuttle.memory.targetRoom=target;shuttle.pos=bank.pos;
  m.colonies[target].relief={worker:shuttle.name,sponsor:name,readyAt:1};
  h.Game.time=25;observe();
  // The child catches up before reload. The shuttle joins the local crew.
  m.colonies[target].growth.importNeed=0;
  h.load('colony.relief').haul(shuttle,m,new Map());
  assert.equal(shuttle.memory.role,'hauler');
  reset();
  h.Game.time=50;observe();
  h.Memory.enclave.colonies[target].growth.importNeed=300;
  h.Memory.enclave.colonies[target].forwardCash=300;
  h.Memory.enclave.colonies[name].forwardReserve=300;
  const run=()=>{
    const snap=h.load('colony.snapshot').create(home.room);
    h.load('economy.spawn').run(snap,h.Memory.enclave,h.Memory.enclave.colonies[name]);
    return snap;
  };
  return {h,home,primary,shuttle,target,run};
}

test('a repeat load reuses spare hauling after reset without a new 600-energy spawn',()=>{
  const {h,home,shuttle,target,run}=shuttleFixture();
  const snap=run();
  assert.equal(home.spawn.calls.length,0);
  assert.equal(shuttle.memory.role,'reliefCarrier');
  assert.equal(h.Memory.enclave.colonies[target].relief.worker,shuttle.name);
  assert.ok(!snap.workers.includes(shuttle),'only regional dispatch may issue intents');
  h.load('colony.relief').haul(shuttle,h.Memory.enclave,new Map());
  assert.equal(shuttle.calls.at(-1).action,'withdraw');
  assert.equal(shuttle.calls.at(-1).amount,300);
});

for(const condition of ['loaded','needed','reserved','evacuating','expiring','spawning','fatigued'])test('relief protects '+condition+' carriers',()=>{
  const {h,home,primary,shuttle,run}=shuttleFixture();
  if(condition==='needed')primary.body.length=14;
  if(condition==='expiring')shuttle.ticksToLive=119;
  if(condition==='spawning')primary.spawning=true;
  if(condition==='fatigued')shuttle.fatigue=1;
  if(condition==='loaded')shuttle.store.energy=50;
  if(condition==='reserved')h.Memory.enclave.assignments={jobs:{'@shuttle':{type:'COLLECT',amount:50}}};
  if(condition==='evacuating')shuttle.memory.evacuation={room:home.room.name};
  run();
  assert.equal(home.spawn.calls[0]?.opts.memory.role,'reliefCarrier');
  assert.equal(shuttle.memory.role,'hauler');
});

test('a storage-less child needs a funded hub before requesting a shuttle',()=>{
  const {h,home,target}=shuttleFixture();
  const m=h.Memory.enclave, name=home.room.name, donor=m.colonies[name], child=m.colonies[target];
  const request=()=>h.load('colony.relief').request(h.load('colony.snapshot').create(home.room),m,donor);
  donor.forwardReserve=300;
  delete child.forwardCash;
  delete child.groundHub;
  assert.equal(request(),null);
  child.groundHub=name;
  child.forwardCash=0;
  assert.equal(request(),null);
  child.forwardCash=100;
  donor.forwardReserve=0;
  assert.equal(request(),null);
  donor.forwardReserve=300;
  assert.equal(request()?.reason,'GROUND_SUPPLY');
});

test('a returning shuttle cannot reload against a different child’s reservation',()=>{
  const {h,home,target,shuttle}=shuttleFixture();
  const m=h.Memory.enclave, donor=m.colonies[home.room.name], child=m.colonies[target];
  donor.forwardReserve=300;
  delete child.forwardCash;
  delete child.groundHub;
  Object.assign(shuttle.memory,{role:'reliefCarrier',targetRoom:target});
  child.relief={worker:shuttle.name,sponsor:home.room.name,readyAt:1};
  const reservations=new Map();
  h.load('colony.relief').haul(shuttle,m,reservations);
  assert.equal(shuttle.calls.some(call=>call.action==='withdraw'),false);
  assert.equal(donor.forwardReserve,300);
  assert.equal(reservations.size,0);
  assert.equal(shuttle.memory.role,'hauler');
});

test('a legacy ground assignment can draw only the assigned hub’s remaining reserve after reset',()=>{
  const {h,home,target,shuttle}=shuttleFixture();
  const name=home.room.name;
  h.Memory.enclave.colonies[name].forwardReserve=80;
  delete h.Memory.enclave.colonies[target].forwardCash;
  Object.assign(shuttle.memory,{role:'reliefCarrier',targetRoom:target});
  h.reset();
  const m=h.Memory.enclave, child=m.colonies[target], relief=h.load('colony.relief');
  const capacity=()=>relief.groundCapacity(home.room,h.Game.rooms[target],m,new Map())?.amount||0;
  assert.equal(child.groundHub,name);
  child.groundHub=target;
  assert.equal(capacity(),0);
  child.groundHub=name;
  assert.equal(capacity(),80);
  relief.haul(shuttle,m,new Map());
  assert.equal(shuttle.calls.at(-1).action,'withdraw');
  assert.equal(shuttle.calls.at(-1).amount,80);
  assert.equal(m.colonies[name].forwardReserve,0);
  assert.equal(capacity(),0);
});
