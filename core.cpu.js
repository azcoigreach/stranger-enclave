'use strict';

const config = require('core.config');

/** @param {number} owned */
function target(owned) {
  return Math.min(Game.cpu.limit, 20 + 10 * owned);
}

/** @type {CpuProfile | undefined} */
let profile;
/** @type {string | undefined} */
let room;
let accounted = 0;

/** Arm for at most 100 ticks, retaining only sums across resets.
 * The first read includes module startup and lazy Memory parsing.
 * @param {BotMemory} memory @param {number} owned */
function begin(memory, owned) {
  const cpu = memory.cpu ||= {target:0, deferred:{}};
  cpu.target = target(owned);
  profile = undefined;
  room = undefined;
  accounted = 0;
  const ticks = Math.min(100, Math.floor(memory.profileTicks || 0));
  if (!(ticks > 0)) return;
  memory.profileTicks = ticks - 1;
  if (!cpu.profile || cpu.profile.to !== Game.time - 1 || cpu.profile.ticks >= 100 || !cpu.profile.remaining) {
    cpu.profile = {from:Game.time, to:Game.time, ticks:0, remaining:0, shared:{}, rooms:{}, total:0, overhead:0, unattributed:0};
  }
  profile = cpu.profile;
  profile.remaining = ticks - 1;
  profile.to = Game.time;
  profile.ticks++;
  accounted = Game.cpu.getUsed();
  profile.shared.init = (profile.shared.init || 0) + accounted;
}

/** @param {string} key */
function section(key) {
  const [name, id] = key.split(':');
  const actor = id && Game.creeps[id];
  const role = actor && actor.memory.role;
  room = actor ? actor.room.name : id && Game.rooms[id] ? id : undefined;
  if (name === 'worker' || name === 'traveler') {
    if (role === 'scout') return 'scouting';
    if (role === 'miner' || role === 'remoteMiner') return 'mining';
    if (role === 'hauler' || role === 'remoteHauler' || role === 'distributor') return 'hauling';
    return 'workers';
  }
  if (name === 'observe' || name === 'survey-leases') return 'scouting';
  if (name === 'mining-access') return 'mining';
  if (name === 'spawn') return 'spawning';
  if (name === 'controller-traffic' || name === 'site-access') return 'movement';
  if (['defense','defense-dispatch','defender','evacuation','spawn-guard'].includes(name)) return 'defense';
  if (['layout','perimeter-migration','envelope','planning'].includes(name)) return 'planning';
  if (['visual','sign','reporting','pixels','economy-observation'].includes(name)) return 'reporting';
  return 'economy';
}

/** Nested timers subtract the full child interval, including its bookkeeping.
 * @template T @param {string} key @param {()=>T} fn @param {boolean} [guard] */
function measure(key, fn, guard = false) {
  const p = profile;
  if (!p) return fn();
  const before = Game.cpu.getUsed(), previous = room, children = accounted;
  const label = guard ? section(key) : key;
  const row = room ? (p.rooms[room] ||= {}) : p.shared;
  const start = Game.cpu.getUsed();
  try { return fn(); }
  finally {
    const end = Game.cpu.getUsed();
    row[label] = (row[label] || 0) + end - start - (accounted - children);
    room = previous;
    const after = Game.cpu.getUsed();
    p.overhead += start - before + after - end;
    accounted = children + after - before;
  }
}

/** Late work shares a soft limit. Retain the original first due tick through a
 * reset. One overdue job per tick can borrow a small slice with bucket headroom.
 * @param {BotMemory} memory */
function scheduler(memory) {
  const cpu = memory.cpu;
  if (!cpu) throw new Error('CPU budget not initialized');
  const prior = cpu.deferred;
  cpu.deferred = {};
  const oldest = Object.keys(prior).filter(k => Game.time - prior[k].since >= config.planningInterval)
    .sort((a,b) => prior[a].since - prior[b].since || a.localeCompare(b))[0];
  /** @param {string} job @param {(allowed:()=>boolean)=>void} run */
  return function schedule(job, run) {
    const start = Game.cpu.getUsed();
    const limit = Math.min(Game.cpu.tickLimit - 5, job === oldest ? Math.max(cpu.target, start + 5) : cpu.target);
    const allowed = () => Game.cpu.bucket >= config.minimumBucket && Game.cpu.getUsed() < limit;
    if (!allowed()) {
      cpu.deferred[job] = {since:prior[job]?.since ?? Game.time,
        reason:Game.cpu.bucket < config.minimumBucket ? 'LOW_BUCKET' : start >= Game.cpu.tickLimit-5 ? 'TICK_LIMIT' : 'ROOM_BUDGET'};
      return false;
    }
    run(allowed);
    return true;
  };
}

/** @param {BotMemory} memory */
function finish(memory) {
  const used = Game.cpu.getUsed();
  if (profile) {
    profile.total += used;
    profile.unattributed += used - accounted;
    profile = undefined;
  }
  const sample = memory.samples[memory.samples.length - 1];
  if (sample?.tick === Game.time) sample.cpu = used;
}

function report() {
  const m = Memory.enclave;
  if (!m?.cpu) return;
  const s = m.samples, last = s[s.length-1];
  return {...m.cpu, tick:last?.tick, actual:last?.cpu, ticks:s.length,
    average:s.length ? s.reduce((n,x)=>n+x.cpu,0)/s.length : null,
    bucket:last?.bucket, bucketChange:last ? last.bucket-s[0].bucket : null};
}
module.exports = {target, begin, measure, scheduler, finish, report};
