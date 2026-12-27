'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, position, store } = require('./harness');

function setup() {
  const h = harness(), home = h.addRoom('E23S47', {level:4});
  const storage = home.room.storage = {id:'bank',my:true,structureType:'storage',pos:position(27,25,home.room.name),store:store(0,1000000)};
  home.objects[h.constants.FIND_STRUCTURES].push(storage);
  const worker = h.addWorker(home.room,'worker',90);
  worker.body = ['work','work','work','carry','carry','carry','move','move','move'].map(type=>({type,hits:100}));
  worker.store = store(90,150);
  const hauler = h.addWorker(home.room,'hauler',500);
  hauler.memory.role='hauler';hauler.memory.sourceId=home.objects[h.constants.FIND_SOURCES][0].id;
  hauler.store=store(500,550);
  const run=(creep=hauler,jobs=new Map())=>h.load('economy.hauler').run(creep,h.load('colony.snapshot').create(home.room),h.Memory.enclave.block,jobs);
  h.load('core.memory').initialize();
  return {h,home,storage,worker,hauler,run};
}

test('haulers bank loads while upgraders still have a working energy buffer',()=>{
  const {storage,hauler,run}=setup();run();
  assert.equal(hauler.calls[0].action,'transfer');assert.equal(hauler.calls[0].target,storage);assert.equal(hauler.calls[0].amount,500);
});

test('a low upgrader gets a bounded refill, then the remaining cargo reaches storage across ticks and reset',()=>{
  const {h,storage,worker,hauler,run}=setup();worker.store.energy=40;run();
  assert.equal(hauler.calls[0].target,worker);assert.equal(hauler.calls[0].amount,50);
  worker.store.energy+=hauler.calls[0].amount;hauler.store.energy-=hauler.calls[0].amount;
  for(let i=0;i<3;i++){
    worker.store.energy-=3;h.Game.time++;h.reset();hauler.calls=[];hauler.actionResults.transfer=-9;run();
    assert.equal(hauler.calls[0].target,storage,'normal controller spending must not retarget the load back to its consumer');
  }
  hauler.calls=[];hauler.actionResults.transfer=0;run();assert.equal(hauler.calls[0].amount,450);
});

test('storage is not withdrawn merely to top up a buffered upgrader',()=>{
  const {storage,hauler,run}=setup();storage.store.energy=1000;hauler.store.energy=0;run();
  assert.ok(!hauler.calls.some(c=>c.action==='withdraw'));
});

test('source gaps withdraw only current home demand and still supply an empty worker',()=>{
  const {storage,worker,hauler,run}=setup();storage.store.energy=1000;worker.store.energy=0;hauler.store.energy=0;run();
  assert.equal(hauler.calls[0].action,'withdraw');assert.equal(hauler.calls[0].amount,90);
  hauler.store.energy=90;hauler.calls=[];run();assert.equal(hauler.calls[0].target,worker);assert.equal(hauler.calls[0].amount,90);
});

test('spawn and tower deficits remain ahead of storage',()=>{
  const {h,home,hauler,run}=setup();home.spawn.store.energy=250;run();assert.equal(hauler.calls[0].target,home.spawn);
  home.spawn.store.energy=300;hauler.calls=[];
  const tower={id:'tower',structureType:'tower',my:true,pos:position(26,26,home.room.name),store:store(999,1000)};
  home.objects[h.constants.FIND_STRUCTURES].push(tower);run();assert.equal(hauler.calls[0].target,tower);assert.equal(hauler.calls[0].amount,1);
});

test('builders and urgent controller protection retain full consumer refills',()=>{
  const {h,home,worker,hauler,run}=setup();
  home.objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[{id:'site',structureType:'extension',pos:position(28,27,home.room.name)}];
  run();assert.equal(hauler.calls[0].target,worker);assert.equal(hauler.calls[0].amount,60);
  home.objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[];home.controller.ticksToDowngrade=100;hauler.calls=[];
  run();assert.equal(hauler.calls[0].target,worker);assert.equal(hauler.calls[0].amount,60);
});

for(const condition of ['absent','unowned','full']) test(`without usable storage (${condition}), haulers retain full worker refills`,()=>{
  const {home,storage,worker,hauler,run}=setup();
  if(condition==='absent')delete home.room.storage;
  if(condition==='unowned')storage.my=false;
  if(condition==='full')storage.store.energy=1000000;
  run();assert.equal(hauler.calls[0].target,worker);assert.equal(hauler.calls[0].amount,60);
});

test('multiple carriers reserve only the worker buffer and bank the next load',()=>{
  const {h,home,storage,worker,hauler,run}=setup();worker.store.energy=40;
  const other=h.addWorker(home.room,'hauler2',50);other.memory.role='hauler';other.memory.sourceId=hauler.memory.sourceId;
  const jobs=new Map();run(hauler,jobs);run(other,jobs);
  assert.equal(hauler.calls[0].amount,50);assert.equal(other.calls[0].target,storage);
});


test('a distributor withdraws storage for extensions even while a worker is empty and source drops are available',()=>{
  const {h,home,storage,worker,hauler}=setup();
  hauler.memory.role='distributor';delete hauler.memory.sourceId;hauler.store.energy=0;storage.store.energy=3000;worker.store.energy=0;
  home.objects[h.constants.FIND_DROPPED_RESOURCES]=[{id:'source-drop',resourceType:'energy',amount:500,pos:position(20,20,home.room.name)}];
  const extension={id:'extension',structureType:'extension',my:true,store:store(0,50),pos:position(25,24,home.room.name)};
  home.objects[h.constants.FIND_STRUCTURES].push(extension);
  const run=()=>h.load('economy.worker').run(hauler,h.load('colony.snapshot').create(home.room),h.Memory.enclave.block,new Map());
  run();assert.equal(hauler.calls[0].action,'withdraw');assert.equal(hauler.calls[0].target,storage);
  hauler.store.energy=hauler.calls[0].amount;hauler.calls=[];h.reset();run();
  assert.equal(hauler.calls[0].action,'transfer');assert.equal(hauler.calls[0].target,extension);assert.equal(hauler.calls[0].amount,50);
});

test('owned storage requests one distributor and counts pending replacements',()=>{
  const {h,home,storage,hauler}=setup();home.room.energyCapacityAvailable=1300;storage.store.energy=3000;
  const request=()=>h.load('economy.production').request(h.load('colony.snapshot').create(home.room),{sources:[],workerWork:0});
  assert.equal(request()?.role,'distributor');assert.equal(request().body.length,12);
  hauler.memory.role='distributor';hauler.spawning=true;assert.equal(request(),null);
  hauler.spawning=false;hauler.ticksToLive=1;assert.equal(request()?.role,'distributor');
});

test('a distributor idles safely after storage loss and never harvests a source',()=>{
  const {h,home,hauler}=setup();hauler.memory.role='distributor';delete hauler.memory.sourceId;hauler.store.energy=0;delete home.room.storage;
  h.load('economy.worker').run(hauler,h.load('colony.snapshot').create(home.room),h.Memory.enclave.block,new Map());
  assert.ok(!hauler.calls.some(c=>['harvest','upgradeController','pickup'].includes(c.action)));
  assert.equal(hauler.memory.task,'DISTRIBUTOR_WAIT_STORAGE');
});


test('storage distributors ignore tower and worker demand and avoid duplicate withdrawals',()=>{
  const {h,home,storage,worker,hauler,run}=setup();hauler.memory.role='distributor';delete hauler.memory.sourceId;
  home.spawn.store.energy=250;run();assert.equal(hauler.calls[0].target,home.spawn);
  home.spawn.store.energy=300;hauler.calls=[];
  const tower={id:'tower',structureType:'tower',my:true,pos:position(26,26,home.room.name),store:store(900,1000)};
  home.objects[h.constants.FIND_STRUCTURES].push(tower);run();assert.equal(hauler.memory.task,'DISTRIBUTOR_WAIT_DEMAND');
  home.spawn.store.energy=250;worker.store.energy=0;storage.store.energy=1000;hauler.store.energy=0;hauler.calls=[];
  const other=h.addWorker(home.room,'distributor2',0);other.memory.role='distributor';
  const jobs=new Map();run(hauler,jobs);run(other,jobs);
  assert.equal(hauler.calls[0].amount,550);assert.ok(!other.calls.some(c=>c.action==='withdraw'));
});


test('a distributor keeps spare cargo ready while workers wait for other carriers instead of returning it to storage',()=>{
  const {worker,hauler,run}=setup();hauler.memory.role='distributor';delete hauler.memory.sourceId;
  run();assert.ok(!hauler.calls.some(c=>c.action==='transfer'));assert.equal(hauler.memory.task,'DISTRIBUTOR_WAIT_DEMAND');
  worker.store.energy=40;hauler.calls=[];run();assert.ok(!hauler.calls.some(c=>c.action==='transfer'));assert.equal(hauler.memory.task,'DISTRIBUTOR_WAIT_DEMAND');
});

function storageCrew() {
  const w = setup();
  const {h, home, hauler, worker} = w;
  worker.store.energy = 0;
  const distributor = h.addWorker(home.room, 'distributor', 0);
  distributor.memory.role = 'distributor';
  const other = h.addWorker(home.room, 'small-hauler', 50);
  other.memory.role = 'hauler';
  other.memory.sourceId = hauler.memory.sourceId;
  hauler.body = ['carry','carry','move','move'].map(type => ({type,hits:100}));
  hauler.store = store(100,100);
  return {...w, distributor, other};
}

test('one source hauler banks a load through competing demand and the distributor refills the spawn from it', () => {
  const {h, home, hauler, other, distributor, storage, worker, run} = storageCrew();
  home.spawn.store.energy = 250;
  home.room.energyAvailable = 250;
  const jobs = new Map();
  run(hauler, jobs);
  assert.equal(hauler.calls[0].target.id, storage.id);
  assert.equal(hauler.calls[0].amount, 100);
  storage.store.energy += hauler.calls[0].amount;
  hauler.store.energy = 0;
  h.Game.time++;
  h.reset();
  run(distributor);
  assert.equal(distributor.calls[0].action, 'withdraw');
  assert.equal(distributor.calls[0].target.id, storage.id);
  distributor.store.energy = distributor.calls[0].amount;
  storage.store.energy -= distributor.store.energy;
  h.Game.time++;
  distributor.calls = [];
  const next = new Map();
  run(distributor, next);
  assert.equal(distributor.calls[0].target.id, home.spawn.id);
  run(other, next);
  assert.equal(other.calls[0].target.id, worker.id);
});

test('a storage hauler waits at its source during a production gap without recycling banked energy', () => {
  const {hauler, storage, run} = storageCrew();
  hauler.store.energy = 0;
  storage.store.energy = 500;
  run();
  assert.equal(hauler.memory.task, 'WAIT_MINER_OUTPUT');
  assert.ok(!hauler.calls.some(c => c.action === 'withdraw'));
});

test('the surviving source hauler continues feeding workers after a global reset', () => {
  const {h, hauler, other, worker, run} = storageCrew();
  delete h.Game.creeps[hauler.name];
  h.reset();
  run(other);
  assert.equal(other.calls[0].target.id, worker.id);
});

test('direct service resumes if the distributor cannot deliver or the room needs emergency energy', () => {
  for (const condition of ['spawning', 'lost move', 'evacuating', 'empty spawn', 'urgent controller', 'low tower', 'hostiles', 'full storage', 'inactive storage']) {
    const {home, h, distributor, storage, hauler, worker, run} = storageCrew();
    let expected = worker;
    if (condition === 'spawning') distributor.spawning = true;
    if (condition === 'lost move') distributor.body.find(p => p.type === 'move').hits = 0;
    if (condition === 'evacuating') distributor.memory.evacuation = {room:home.room.name};
    if (condition === 'empty spawn') {
      home.room.energyAvailable = home.spawn.store.energy = 0;
      expected = home.spawn;
    }
    if (condition === 'urgent controller') home.controller.ticksToDowngrade = 10;
    if (condition === 'low tower') {
      expected = {id:'tower', my:true, structureType:'tower', store:store(200,1000), pos:position(20,22,home.room.name)};
      home.objects[h.constants.FIND_STRUCTURES].push(expected);
    }
    if (condition === 'inactive storage') storage.isActive = () => false;
    if (condition === 'hostiles') home.objects[h.constants.FIND_HOSTILE_CREEPS] = [{id:'enemy'}];
    if (condition === 'full storage') storage.store.energy = 1000000;
    run();
    assert.equal(hauler.calls[0].target.id, expected.id, condition);
  }
});

test('distributor reports empty storage when it has nothing to withdraw', () => {
  const {distributor, run} = storageCrew();
  run(distributor);
  assert.equal(distributor.memory.task, 'DISTRIBUTOR_WAIT_ENERGY');
});

test('an empty storage can request a distributor while a local source carrier is working', () => {
  const {h, home} = setup();
  const request=h.load('economy.production').request(h.load('colony.snapshot').create(home.room), {sources:[],workerWork:0});
  assert.equal(request?.role,'distributor');
});

test('the hauler on a staffed source supplies storage ahead of a larger carrier on an idle source', () => {
  const {h, home, hauler, other, storage, worker, run} = storageCrew();
  const miner = h.addWorker(home.room, 'miner', 0);
  miner.memory.role = 'miner';
  other.memory.sourceId = miner.memory.sourceId = home.objects[h.constants.FIND_SOURCES][1].id;
  run(hauler);
  assert.equal(hauler.calls[0].target.id, worker.id);
  run(other);
  assert.equal(other.calls[0].target.id, storage.id);
});

test('a storage delivery is capped by space left after other incoming reservations', () => {
  const {storage, hauler, worker, run} = storageCrew();
  storage.store.energy = 999950;
  const jobs = new Map([[storage.id, 40]]);
  run(hauler, jobs);
  assert.equal(hauler.calls[0].target.id, storage.id);
  assert.equal(hauler.calls[0].amount, 10);
  hauler.calls = [];
  run(hauler, jobs);
  assert.equal(hauler.calls[0].target.id, worker.id);
});

test('reserve recovery feeds one upgrader and retains energy beyond its needs',()=>{
  const {h,home,storage,hauler,run}=setup();
  const extra=h.addWorker(home.room,'worker2',0);
  h.Memory.enclave.colonies[home.room.name]={budget:{reserveFloor:50000}};
  run();assert.equal(hauler.calls[0].target,storage);
  storage.store.energy=51000;hauler.calls=[];run();assert.equal(hauler.calls[0].target,extra);
});

test('during an incursion carriers reserve low towers first and still fund defense spawning', () => {
  const {home,h,hauler,distributor,run}=storageCrew();
  const tower={id:'guard-tower',structureType:'tower',my:true,store:store(400,1000),pos:position(24,25,home.room.name)};
  home.objects[h.constants.FIND_STRUCTURES].push(tower);
  home.objects[h.constants.FIND_HOSTILE_CREEPS]=[{id:'raider'}];
  home.spawn.store.energy=0;distributor.store=store(200,200);
  const jobs=new Map();run(hauler,jobs);run(distributor,jobs);
  assert.equal(hauler.calls[0].target.id,tower.id);
  assert.equal(distributor.calls[0].target.id,home.spawn.id);
});

test('bootstrap generalists fund tower and spawn when no source carrier is available',()=>{
  const {home,h,hauler,worker}=setup();
  delete h.Game.creeps[hauler.name];
  worker.store=store(100,100);
  const tower={id:'guard-tower',structureType:'tower',my:true,store:store(430,1000),pos:position(24,25,home.room.name)};
  home.objects[h.constants.FIND_STRUCTURES].push(tower);
  home.objects[h.constants.FIND_HOSTILE_CREEPS]=[{id:'visitor'}];home.spawn.store.energy=0;
  const backup=h.addWorker(home.room,'backup',50);
  const colony=h.load('colony.snapshot').create(home.room),jobs=new Map();
  const run=c=>h.load('economy.worker').run(c,colony,h.Memory.enclave.block,jobs);
  run(worker);run(backup);
  assert.equal(worker.calls[0].target.id,tower.id);
  assert.equal(backup.calls[0].target.id,home.spawn.id);
});
