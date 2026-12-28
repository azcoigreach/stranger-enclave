'use strict';

const config = require('core.config');
const version = require('version');
const size = config.cpuWindowTicks;
const capacity = Math.floor(size / 20) + 1;

// Nearest-rank p95 is the floor(n / 20) + 1 highest value, even for a
// partial window. Most ticks need just one comparison once the tail fills.
/** @param {number[]} top @param {number} used */
function retain(top, used) {
  if (top.length === capacity && used <= top[capacity - 1]) return;
  if (top.length === capacity) top.pop();
  let i = top.length;
  while (i && top[i-1] < used) {
    top[i] = top[i-1];
    i--;
  }
  top[i] = used;
}

/** @param {CpuHistory} history @param {CpuAccumulator} window @param {string} reason */
function close(history, window, reason) {
  const {sum, top, ...fields} = window;
  const mean = sum / fields.ticks;
  const full = reason === 'complete';
  const list = full ? history.completed : history.partial;
  list.push({...fields, point:'afterVisuals', reason, mean, p95:top[Math.floor(fields.ticks / 20)],
    perRoom:fields.rooms ? mean / fields.rooms : null,
    targetPercent:fields.target ? 100 * mean / fields.target : null,
    limitPercent:fields.limit ? 100 * mean / fields.limit : null});
  const keep = full ? config.cpuWindowCount : config.cpuPartialCount;
  if (list.length > keep) list.splice(0, list.length - keep);
  delete history.current;
}

/** Reuse the final scheduler reading and existing roster counts. No room scans.
 * @param {NonNullable<BotMemory['cpu']>} cpu @param {number} used @param {number} rooms
 * @param {number} creeps @param {boolean} pixel @param {boolean} profiled @param {number} [endCount] */
function record(cpu, used, rooms, creeps, pixel, profiled, endCount = creeps) {
  const history = cpu.history ||= {completed:[], partial:[]};
  const {limit, bucket} = Game.cpu;
  const shard = Game.shard?.name ?? 'unknown', gcl = Game.gcl?.level ?? 0;
  const old = history.current;
  if (old) {
    const reason = old.to + 1 !== Game.time ? 'gap' :
      old.version !== version ? 'version' : old.shard !== shard ? 'shard' :
      old.rooms !== rooms ? 'rooms' : old.limit !== limit ? 'limit' :
      old.target !== cpu.target ? 'target' : old.gcl !== gcl ? 'gcl' : undefined;
    if (reason) close(history, old, reason);
  }
  const w = history.current ||= {version, shard, gcl, rooms, limit, target:cpu.target,
    from:Game.time, to:Game.time, ticks:0, sum:0, peak:0, overTarget:0, overLimit:0,
    bucketStart:bucket, bucketMin:bucket, bucketEnd:bucket, pixels:0,
    creepsStart:creeps, creepsEnd:creeps, profiled:0, top:[]};
  w.to = Game.time;
  w.ticks++;
  w.sum += used;
  w.peak = Math.max(w.peak, used);
  w.bucketEnd = bucket;
  w.bucketMin = Math.min(w.bucketMin, bucket);
  w.creepsEnd = endCount;
  if (used > w.target) w.overTarget++;
  if (used > limit) w.overLimit++;
  if (pixel) w.pixels++;
  if (profiled) w.profiled++;
  retain(w.top, used);
  if (w.ticks === size) close(history, w, 'complete');
}

module.exports = {record};
