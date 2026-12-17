'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {harness} = require('./harness');

function setup({history = 10, current = 10} = {}) {
  const h = harness();
  const {room} = h.addRoom();
  const worker = h.addWorker(room, 'first');
  h.addWorker(room, 'second');
  const memory = h.load('core.memory').initialize();
  h.Game.time = 101;
  memory.samples = Array.from({length: 99}, (_, i) => ({tick: i + 2, cpu: history, bucket: 10000}));
  memory.pixels = {enabled: true};
  h.Game.cpu.getUsed = () => current;
  const attempts = [];
  h.Game.cpu.generatePixel = () => {
    attempts.push(h.Game.time);
    assert.equal(h.Memory.enclave.samples.at(-1).tick, h.Game.time);
    assert.ok(worker.calls.length);
    return 0;
  };
  return {h, memory, attempts};
}

test('one shot at exactly 30% runs last, counts once and stays off after reset', () => {
  const {h, memory, attempts} = setup({history: 30, current: 30});
  memory.pixels.enabled = 'once';
  h.tick();
  assert.deepEqual(attempts, [101]);
  assert.equal(memory.pixels.generated, 1);
  assert.equal(memory.pixels.lastGenerated, 101);
  assert.equal(memory.pixels.enabled, false);
  h.reset(); h.Game.time++; h.Game.cpu.bucket = 67; h.tick();
  assert.equal(h.context.status().pixels.lowestBucket, 67);
  assert.equal(h.context.status().pixels.refilledAt, undefined);
  assert.equal(h.Memory.enclave.defense.tick, 102);
  h.Game.time++; h.Game.cpu.bucket = 10000; h.tick();
  assert.equal(h.context.status().pixels.refilledAt, 103);
  assert.deepEqual(attempts, [101]);
  assert.equal(h.context.status().pixels.generated, 1);
});

test('default-off, partial bucket, high current or average CPU, and incomplete history defer', () => {
  for (const [label, change] of [
    ['default', ({memory}) => {delete memory.pixels;}],
    ['bucket', ({h}) => {h.Game.cpu.bucket = 9999;}],
    ['current CPU', ({h}) => {h.Game.cpu.getUsed = () => 30.01;}],
    ['average CPU', ({memory}) => {memory.samples.forEach(s => {s.cpu = 31;});}],
    ['incomplete', ({memory}) => {memory.samples.shift();}],
    ['missed tick', ({memory}) => {memory.samples[0].tick--;}],
  ]) {
    const fixture = setup();
    change(fixture);
    fixture.h.tick();
    assert.deepEqual(fixture.attempts, [], label);
    assert.equal(fixture.memory.pixels?.generated, undefined, label);
  }
});

test('recovery in a second room, queued planning and an active incident each protect the shard', () => {
  const {h, memory, attempts} = setup();
  const other = h.addRoom('W4N1');
  h.tick();
  assert.deepEqual(attempts, []);
  h.addWorker(other.room, 'third'); h.addWorker(other.room, 'fourth');
  const record = memory.colonies.W4N1;
  record.planning = 'SEARCHING_FOR_ACCESSIBLE_PLACEMENT';
  h.Game.time++; h.tick();
  assert.deepEqual(attempts, []);
  memory.colonies.W4N1.planning = 'BOOTSTRAP_PHASE_COMPLETE';
  memory.defense.rooms.W4N2 = {mode:'evacuate', lastThreat:102, roster:[], assigned:[], fallbacks:[]};
  h.Game.time++; h.tick();
  assert.deepEqual(attempts, []);
  memory.defense.rooms.W4N2.mode = 'clear';
  h.Game.time++; h.tick();
  assert.deepEqual(attempts, [104]);
});

test('missing API is quiet and a rejected attempt keeps the one-shot armed', () => {
  const {h, memory} = setup();
  memory.pixels.enabled = 'once';
  delete h.Game.cpu.generatePixel;
  h.tick(); h.Game.time++; h.tick();
  assert.equal(memory.pixels.generated, undefined);
  assert.equal(memory.alerts.pixels, undefined);
  assert.equal(h.logs.filter(line => /pixel/i.test(line)).length, 0);
  let calls = 0;
  h.Game.cpu.generatePixel = () => { calls++; return -6; };
  h.Game.time++; h.tick();
  assert.equal(calls, 1);
  assert.equal(memory.pixels.enabled, 'once');
  assert.equal(memory.pixels.generated, undefined);
});

test('mature capacity work blocks spending and a validated proposal awaiting review releases it', () => {
  const {h, memory, attempts} = setup();
  h.Game.cpu.bucket = 9999;
  h.tick();
  h.Game.cpu.bucket = 10000;
  const room = h.Game.rooms.W5N1;
  room.controller.level = 4;
  const record = memory.colonies.W5N1;
  record.perimeterProposal = {status: 'CAPACITY_VALIDATION'};
  record.perimeter = {version: 1, tiles: []};
  const key = h.load('planning.mature').policyKey();
  record.mature = {policyKey: key, status: 'RESERVING'};
  room.storage = {my: true};
  const colonies = [h.load('colony.snapshot').create(room)];
  // Exercise the decision between planner steps without advancing the proposal.
  const run = h.load('economy.pixels').run;
  run(memory, colonies);
  assert.deepEqual(attempts, []);
  assert.equal(memory.pixels.reason, 'PLANNING:W5N1');
  record.perimeterProposal.status = 'MIGRATION_REVIEW';
  record.mature.status = 'RESERVED';
  run(memory, colonies);
  assert.deepEqual(attempts, [101]);
});
