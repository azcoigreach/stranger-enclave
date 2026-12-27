'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, position } = require('./harness');

function setup() {
  const h = harness();
  const {room, objects, spawn} = h.addRoom('E23S47', {level:4});
  room.energyAvailable = room.energyCapacityAvailable = 600;
  room.controller.ticksToDowngrade = 40000;
  const sites = objects[h.constants.FIND_MY_CONSTRUCTION_SITES] = ['storage', 'extension', 'tower'].map((type, i) =>
    ({id:type, structureType:type, progress:0, pos:position(24 + i, 25, room.name)}));
  const workers = ['a','b','c','d','e','f'].map(name => h.addWorker(room, name, 50));
  const miner = h.addWorker(room, 'miner');
  miner.memory.role = 'miner';
  const [hauler, secondHauler] = ['hauler1','hauler2'].map(name => {
    const creep = h.addWorker(room, name, 50);
    creep.memory.role = 'hauler';
    creep.memory.sourceId = objects[h.constants.FIND_SOURCES][0].id;
    return creep;
  });
  const block = h.load('core.memory').initialize().block;
  const snapshot = () => h.load('colony.snapshot').create(room);
  const run = (creep, jobs = new Map()) => {
    creep.calls = [];
    h.load('economy.worker').run(creep, snapshot(), block, jobs);
    return creep.calls;
  };
  return {h, room, spawn, workers, hauler, secondHauler, sites, run, snapshot};
}

test('a fed RCL4 colony keeps one upgrader and builds tower, early capacity, storage and remaining extensions in order', () => {
  const {h, room, workers, sites, run} = setup();
  workers[0].pos = position(10,10,room.name);
  for (const target of ['tower', 'extension', 'storage', 'extension']) {
    const calls = workers.flatMap(w => run(w));
    assert.equal(calls.filter(call => call.action === 'upgradeController').length, 1);
    assert.deepEqual(calls.filter(call => call.action === 'build').map(call => call.target.id), Array(5).fill(target));
    if (target === 'extension') room.energyCapacityAvailable = 800;
    else sites.splice(sites.findIndex(s => s.id === target), 1);
    h.Game.time++;
    h.reset();
  }
  sites.length = 0;
  assert.ok(workers.every(w => !run(w).some(call => call.action === 'build')));
});

test('haulers supply empty builders, share outstanding deliveries and keep spawn and downgrade priority', () => {
  const {h, room, spawn, workers, hauler, secondHauler, run} = setup();
  for (const w of workers) w.store.energy = 0;
  const jobs = new Map();
  assert.equal(run(hauler, jobs)[0].target, workers[1]);
  assert.equal(run(secondHauler, jobs)[0].target, workers[2]);
  spawn.store.energy = 250;
  assert.equal(run(hauler)[0].target, spawn);
  spawn.store.energy = 300;
  room.controller.ticksToDowngrade = 10;
  h.reset();
  assert.equal(run(hauler)[0].target, workers[0]);
  workers[5].store.energy = 50;
  assert.ok(!run(workers[5]).some(call => call.action === 'build'));
});

test('a planner with a working tower and only 600 spawn capacity places another extension', () => {
  const {h, room, sites, snapshot} = setup();
  sites.length = 0;
  const colony = snapshot();
  colony.structures.push({id:'tower', structureType:'tower', my:true, pos:position(29,25,room.name)});
  const record = {};
  for (let i = 0; i < 10 && !room.siteCalls.length; i++) h.load('planning.bootstrap').run(colony,record,()=>true);
  assert.equal(room.siteCalls[0]?.type,'extension');
});

test('after a controller delivery gap a hauler refills the protected upgrader and returns to construction', () => {
  const {room, workers, hauler, secondHauler, run} = setup();
  for (const worker of workers) worker.store.energy = 0;
  room.controller.ticksToDowngrade = 39900;
  const jobs = new Map();
  assert.equal(run(hauler, jobs)[0].target, workers[0]);
  assert.equal(run(secondHauler, jobs)[0].target, workers[1]);
});

test('a progressing builder reuses reachability only while the same site wins', () => {
  const {h,room,workers,sites,run}=setup(),c=workers[1];
  c.actionResults.build=h.constants.ERR_NOT_IN_RANGE;
  let probes=0;
  function step(x){
    h.Game.time++;
    c.pos=position(x,25,room.name);
    const search=c.pos.findPathTo.bind(c.pos);
    c.pos.findPathTo=(target,opts)=>{
      if(opts?.range===3)probes++;
      return search(target,opts);
    };
    const calls=run(c);
    assert.ok(calls.some(a=>a.action==='move'));
    h.persistMemory();
    return calls.find(a=>a.action==='build')?.target.id;
  }
  assert.equal(step(10),'tower');
  assert.equal(step(11),'tower');
  assert.equal(step(12),'tower');
  assert.equal(probes,1);
  assert.equal(step(13),'tower');
  assert.equal(step(14),'tower');
  assert.equal(probes,1);
  assert.equal(step(15),'tower');
  assert.equal(probes,2,'a progressing worker still rechecks at the deadline');
  assert.equal(step(15),'tower');
  assert.equal(probes,3,'stationary workers recheck');
  sites.pop();
  assert.equal(step(16),'extension');
  assert.equal(probes,4,'the next site needs a new proof');
  room.controller.ticksToDowngrade=100;
  h.Game.time++;
  const emergency=run(c);
  assert.equal(c.memory.task,'MOVE_UPGRADE_STATION');
  assert.ok(emergency.some(a=>a.action==='move' && a.target.inRangeTo(room.controller,3)));
  assert.ok(!emergency.some(a=>a.action==='build'));
});

test('a moving builder reports one probe, a cache hit and two movement intents',()=>{
  const {h,room,workers,run}=setup(),c=workers[1],cpu=h.load('core.cpu');
  c.actionResults.build=h.constants.ERR_NOT_IN_RANGE;
  h.Memory.enclave.profileTicks=2;
  for(const x of [10,11]){
    h.Game.time++;
    c.pos=position(x,25,room.name);
    const m=h.Memory.enclave;
    cpu.begin(m,1);
    cpu.measure('worker:'+c.name,()=>run(c),true);
    cpu.finish(m);
    h.persistMemory();
  }
  const rows=cpu.report().profile.actors.filter(a=>a.actor===c.name);
  assert.ok(rows.some(a=>a.kind==='reach'&&a.calls===1&&a.hits===1));
  assert.ok(rows.some(a=>a.kind==='intent'&&a.calls===2));
});
