'use strict';

const config = require('core.config');

/** One coordinator per tick. Each persisted job is the owner's reservation.
 * Rebuild totals from live jobs, never from a second persistent balance.
 * @param {BotMemory} memory @param {Set<string>} [preempted] */
function create(memory, preempted) {
  /** @type {Map<string,number>} */
  const totals = new Map();
  /** @type {Map<string,{id:string}>} */
  const pending = new Map();
  /** @type {Set<string>} */
  const handled = new Set();
  /** @type {Map<string,Assignment>} */
  const expired = new Map();

  /** @param {Assignment} job @param {number} amount */
  function adjust(job, amount) {
    if (job.shared || !amount) return;
    const key = job.type + ':' + job.target;
    const next = (totals.get(key) || 0) + amount;
    if (next > 0) totals.set(key, next);
    else totals.delete(key);
  }

  /** @param {string} name @param {ReleaseReason} reason */
  function release(name, reason) {
    const state = memory.assignments;
    const job = state?.jobs['@' + name];
    if (!state || !job) return;
    delete state.jobs['@' + name];
    pending.delete(name);
    adjust(job, -job.amount);
    state.reasons[reason] = (state.reasons[reason] || 0) + 1;
    state.last = {name, tick:Game.time, reason, type:job.type, target:job.target};
  }

  if (memory.assignments) {
    for (const [key, job] of Object.entries(memory.assignments.jobs)) {
      const name = key.slice(1), creep = Game.creeps[name];
      adjust(job, job.amount);
      if (!creep || creep.id !== job.owner) release(name, 'DEATH');
      else if (preempted?.has(name) || creep.memory.role !== job.role || creep.memory.home !== job.home || creep.spawning ||
          (job.room && (job.room !== creep.room.name || job.source !== creep.memory.sourceId)))
        release(name, 'PREEMPTED');
      else if ((job.type === 'COLLECT' && !creep.store.getFreeCapacity(RESOURCE_ENERGY)) ||
               (job.type === 'DELIVER' && !creep.store.getUsedCapacity(RESOURCE_ENERGY)))
        release(name, 'INVALID');
      else if (Game.time >= job.expires) {
        // Give another worker one turn to claim a stalled target.
        expired.set(name, job);
        release(name, 'TIMEOUT');
      } else if (job.missionSince !== undefined) {
        // A room is a destination even without vision. Its dispatcher must
        // renew the order this tick before it survives finish().
        pending.set(name, {id:job.target});
      } else {
        // Missing vision releases the claim without marking the object destroyed.
        try {
          const target = Game.getObjectById(job.target);
          if (!target) release(name, 'TARGET_LOST');
          else if (job.type==='DELIVER' && !job.shared) {
            // Rebuild from the new tick's stores before any other carrier
            // prices a withdrawal. Never promise cargo the owner no longer has.
            const receiver=/** @type {Creep | AnyStoreStructure} */(target);
            const free=receiver.store?.getFreeCapacity(RESOURCE_ENERGY);
            const amount=Math.min(job.amount,creep.store.getUsedCapacity(RESOURCE_ENERGY),free || 0);
            if (!free || receiver.pos.roomName!==creep.room.name) release(name,'INVALID');
            else {
              adjust(job,amount-job.amount);
              job.amount=amount;
              pending.set(name,target);
            }
          } else pending.set(name, target);
        } catch (error) {
          release(name, 'FAULT');
          require('core.runtime').alert(memory, 'assignment:' + name, String(error));
        }
      }
    }
  }

  /** The emergency coordinator owns this turn. Never restore its old job blindly.
   * @param {string} name */
  function interrupt(name) {
    release(name, 'PREEMPTED');
    handled.add(name);
  }

  /** Called after higher priority systems have chosen their actors. A role owns
   * validation and actions. Only the idle path may call the selector.
   * @template {{id:string}} T
   * @param {Creep} creep @param {AssignmentPolicy<T>} policy
   * @returns {boolean} Whether this turn is taken, including rejected intents. */
  function run(creep, policy) {
    const name = creep.name;
    if (taken(name)) return true;
    const key = '@' + name;
    let job = memory.assignments?.jobs[key];
    // Only a matching policy may consume a resolved target. Its capacity
    // callback also validates the target against current room/role constraints.
    let target = /** @type {T|undefined} */ (pending.get(name));
    if (job && (job.type !== policy.type || job.priority !== policy.priority)) {
      release(name, !job.shared && policy.shared ? 'PREEMPTED' : 'PRIORITY');
      job = undefined;
    }
    const stalled = expired.get(name);
    /** @param {T} candidate */
    function available(candidate) {
      if (stalled?.type === policy.type && stalled.target === candidate.id) return 0;
      if (policy.shared) return Math.min(policy.demand, policy.capacity(candidate));
      const held = totals.get(policy.type + ':' + candidate.id) || 0;
      const own = job?.target === candidate.id ? job.amount : 0;
      return Math.max(0, Math.min(policy.demand, policy.capacity(candidate) - held + own));
    }

    if (job && target) {
      const amount = Math.min(available(target), job.amount);
      if (amount > 0) {
        if (amount !== job.amount) {
          adjust(job, amount - job.amount);
          job.amount = amount;
        }
        const left = policy.remaining(target);
        if (left < job.progress) {
          job.progress = left;
          job.expires = Game.time + config.intervals.assignmentStall;
        }
      } else {
        release(name, 'INVALID');
        job = undefined;
      }
    }
    if (!job) {
      if (policy.demand <= 0) return false;
      target = policy.select(available) || undefined;
      if (!target) return false;
      const amount = available(target);
      if (!(amount > 0)) return false;
      const state = memory.assignments ||= {jobs:{}, acquired:0, reasons:{}};
      job = {owner:creep.id, role:creep.memory.role, home:creep.memory.home,
        type:policy.type, target:target.id, priority:policy.priority, amount,
        progress:policy.remaining(target), expires:Game.time + config.intervals.assignmentStall};
      if (policy.shared) job.shared = true;
      state.jobs[key] = job;
      state.acquired++;
      adjust(job, amount);
    }

    if (!target) return false;
    pending.delete(name);
    handled.add(name);
    try {
      const result = policy.execute(target, job.amount);
      if (result !== 'TRAVEL') release(name, result);
    } catch (error) {
      release(name, 'FAULT');
      throw error;
    }
    return true;
  }

  /** Keep the dispatcher's order across borders and changes of action.
   * A mission reserves no resource and never advances the intel clock.
   * @param {Creep} creep @param {MissionType} type @param {string} target
   * @param {number} since */
  function mission(creep,type,target,since) {
    const name = creep.name;
    if (taken(name)) return;
    let job = current(name);
    if (!job || job.type !== type || job.target !== target || job.missionSince !== since) {
      if (job) release(name,'PRIORITY');
      const state = memory.assignments ||= {jobs:{}, acquired:0, reasons:{}};
      job = {owner:creep.id, role:creep.memory.role, home:creep.memory.home,
        type, target, missionSince:since, amount:0, priority:0, progress:0, expires:0};
      state.jobs['@'+name] = job;
      state.acquired++;
    }
    job.expires = Game.time + config.intervals.assignmentStall;
    if (creep.room.name !== target) delete job.onSite;
    else if (!job.onSite) {
      creep.memory.lastArrival = {type,room:target,tick:Game.time};
      job.onSite = true;
    }
    pending.delete(name);
    handled.add(name);
  }

  /** Cargo amounts move from pending claims to the tick's delivery map at
   * dispatch. Only other carriers that have not run yet count here.
   * @param {string} name @param {string} type @param {string} id */
  function outstanding(name,type,id) {
    const total = totals.get(type + ':' + id);
    if (!total) return 0;
    const own = current(name);
    return own?.type === type && own.target === id ? total - own.amount : total;
  }

  /** Record a trip only after the role's traffic and funding checks. The
   * tick-local map already includes this quantity. Never add it twice.
   * @param {Creep} creep @param {string} type @param {string} target
   * @param {number} amount @param {number} remaining @param {number} priority */
  function track(creep,type,target,amount,remaining,priority) {
    const name = creep.name;
    if (taken(name)) return;
    const old = current(name);
    if (old && old.type === type && old.target === target && old.priority === priority) {
      adjust(old,-old.amount);
      old.amount = amount;
      if (remaining < old.progress) {
        old.progress = remaining;
        old.expires = Game.time + config.intervals.assignmentStall;
      }
      pending.delete(name);
    } else {
      if (old) release(name,'PRIORITY');
      const state = memory.assignments ||= {jobs:{}, acquired:0, reasons:{}};
      state.jobs['@'+name] = {owner:creep.id, role:creep.memory.role, home:creep.memory.home,
        source:creep.memory.sourceId, room:creep.room.name, type, target, amount, priority,
        progress:remaining, expires:Game.time + config.intervals.assignmentStall};
      state.acquired++;
    }
    handled.add(name);
  }

  /** @param {string} name @param {ReleaseReason} reason */
  function end(name,reason) {
    if (pending.has(name)) release(name,reason);
  }

  // Tasks skipped by evacuation, traffic, changed funding or another owner
  // cannot keep a claim into the next tick.
  function finish() {
    for (const name of pending.keys()) release(name, 'PREEMPTED');
  }
  /** @param {string} name */
  function taken(name) { return handled.has(name) || preempted?.has(name) === true; }
  /** @param {string} name */
  function skip(name) { if (pending.has(name)) interrupt(name); }
  /** @param {string} name */
  function current(name) { return pending.has(name) ? memory.assignments?.jobs['@' + name] : undefined; }
  /** @param {string} name */
  function stalled(name) { return expired.get(name)?.target; }
  return {run, interrupt, skip, finish, taken, current, stalled, outstanding, track, mission, end};
}

/** On demand only. Serialize the ledger, never live targets or the entire bot.
 * @param {string} [name] */
function report(name) {
  const state = Memory.enclave?.assignments;
  const rows = Object.values(state?.jobs || {});
  const job = name && state?.jobs['@' + name];
  const cm = name ? Game.creeps[name]?.memory : undefined;
  return {task:cm?.task, lastArrival:cm?.lastArrival && {...cm.lastArrival},
    active:rows.length, reserved:rows.reduce((n,j)=>n+(j.shared ? 0 : j.amount),0),
    acquired:state?.acquired || 0, reasons:{...state?.reasons},
    last:state?.last && {...state.last}, job:job ? {...job} : undefined,
    bytes:state ? encodeURIComponent(JSON.stringify(state)).replace(/%[0-9A-F]{2}/g,'x').length : 0};
}

module.exports = {create, report};
