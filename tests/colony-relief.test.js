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
