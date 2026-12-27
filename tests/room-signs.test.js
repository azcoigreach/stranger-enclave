'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, position } = require('./harness');

const colonyMark = 'Colony of the Stranger Enclave | ';
const miningMark = 'Mining grounds of the Stranger Enclave | ';

test('a colony upgrader signs once, keeps upgrading, and uses current staffing after a reset', () => {
  const h = harness(), { room, controller, spawn } = h.addRoom();
  const worker = h.addWorker(room, 'first', 50);
  worker.pos = position(10, 11, room.name);
  for (let i = 1; i < 4; i++) h.addWorker(room, 'other' + i, 50);
  const signs = () => worker.calls.filter(c => c.action === 'signController').map(c => c.resource);
  h.tick();
  assert.deepEqual(signs(), [colonyMark + '🟢 🔷']);
  assert.ok(worker.calls.some(c => c.action === 'upgradeController'));
  assert.equal(spawn.calls.length, 0);
  controller.sign = { text: signs()[0] };
  h.Game.time++; h.reset(); worker.calls = []; h.tick();
  assert.deepEqual(signs(), []);
  delete h.Game.creeps.other1;
  worker.pos = position(20, 20, room.name);
  h.Game.time++; h.tick();
  assert.deepEqual(signs(), []);
  worker.pos = position(10, 11, room.name);
  h.Game.time++; h.tick();
  assert.deepEqual(signs(), [colonyMark + '🟢 🔶']);
});

test('developed quotas require a complete window of comparable source targets', () => {
  const h = harness(), { room } = h.addRoom();
  const colony = h.load('colony.snapshot').create(room);
  const plan = colony.demand = { specialized: true, sources: [{id:'s', reachable:true, income:10}] };
  const record = { economy: { ticks:1, lastTick:1 } };
  const signs = h.load('reporting.signs');
  const quota = () => signs.colonyText(colony, record).split(' ').at(-1);
  for (let tick = 1; tick <= 301; tick++) {
    h.Game.time = record.economy.lastTick = tick;
    signs.observe(colony, record);
  }
  assert.equal(quota(), '◇');
  record.economy.lastWindow = {ticks:300, bySource:{s:2999}};
  assert.equal(quota(), '🔶');
  record.economy.lastWindow.bySource.s = 3000;
  assert.equal(quota(), '🔷');
  plan.sources[0].income = 5;
  signs.observe(colony, record);
  assert.equal(quota(), '◇');
  h.Game.time += 350; record.economy.lastTick = h.Game.time;
  signs.observe(colony, record);
  assert.equal(quota(), '◇');
});

test('the reserver signs on contact, keeps reserving and reads all local source crews and deliveries', () => {
  const h = harness(), home = h.addRoom(), away = h.addRoom('W4N1');
  delete h.Game.spawns[away.spawn.name];
  away.controller.my = false; delete away.controller.owner;
  const m = h.load('core.memory').initialize();
  m.intel[home.room.name] = {owner:'test'};
  const ops = away.objects[h.constants.FIND_SOURCES].map(s => ({
    sourceId:s.id, room:away.room.name, reason:'ACTIVE', grossIncome:10, measuredTick:501,
    deliverySample:{tick:501, from:1, rate:10}, signTarget:{key:'10',since:1,tick:501}
  }));
  const record = m.colonies[home.room.name] = { expansion:{remotes:ops} };
  const reserver = h.addWorker(away.room, 'reserver');
  Object.assign(reserver.memory, {role:'reserver', home:home.room.name, targetRoom:away.room.name});
  reserver.pos = position(9,10,away.room.name);
  for (const op of ops) for (const role of ['remoteMiner','remoteHauler']) {
    const c = h.addWorker(away.room, role + op.sourceId);
    Object.assign(c.memory, {role, home:home.room.name, targetRoom:away.room.name, sourceId:op.sourceId});
  }
  h.Game.time = 501;
  function visit() {
    reserver.calls = [];
    h.load('operations.roles').run(reserver,h.Memory.enclave,new Map());
    return reserver.calls.map(c => c.action === 'signController' ? c.resource : c.action);
  }
  assert.deepEqual(visit(), ['reserveController']);
  away.controller.reservation = {username:'test',ticksToEnd:4000};
  assert.deepEqual(visit(), ['reserveController',miningMark + '🟢 🔷']);
  ops[1].deliverySample.rate = 9;
  delete h.Game.creeps['remoteMiner' + ops[1].sourceId];
  assert.deepEqual(visit(), ['reserveController',miningMark + '🟡 🔶']);
  record.expansion.remotes[0].deliverySample.rate = -1;
  h.reset();
  assert.deepEqual(visit(), ['reserveController',miningMark + '🟡 ◇']);
  away.controller.sign = {text:miningMark + '🟡 ◇'};
  assert.deepEqual(visit(), ['reserveController']);
  away.controller.reservation.username = 'other';
  assert.deepEqual(visit(), []);
});

test('upgrader takes a short open approach while working and yields to safety and traffic', () => {
  const h = harness(), {room, controller} = h.addRoom();
  const worker = h.addWorker(room, 'upgrader', 50);
  worker.pos = position(12,10,room.name);
  const colony = h.load('colony.snapshot').create(room);
  colony.upgraders = [worker];
  const signs = h.load('reporting.signs');
  const record = {desired:2};
  h.Game.time = 50;
  worker.pos.findPathTo = (_pos, options) => {
    assert.equal(options.range, 1);
    assert.equal(options.ignoreCreeps, false);
    return [{x:11,y:10}];
  };
  signs.owned(colony, record);
  assert.deepEqual(worker.calls.map(c => c.action), ['path']);
  worker.calls = [];
  controller.ticksToDowngrade = 100;
  h.Game.time++;
  signs.owned(colony, record);
  assert.deepEqual(worker.calls, []);
  worker.pos = position(11,10,room.name);
  h.load('movement.yield').hold(worker);
  signs.owned(colony, record);
  assert.deepEqual(worker.calls, []);
  h.Game.time++;
  signs.owned(colony, record);
  assert.equal(worker.calls[0].resource, colonyMark + '🔴 ◇');
});
