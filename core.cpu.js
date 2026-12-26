'use strict';

const config = require('core.config');

/** @param {number} owned */
function target(owned) {
  return Math.min(Game.cpu.limit, config.baseCpu + config.cpuPerRoom * owned);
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
  if(!since)since=Game.time;
  cpu.target = target(owned);
  profile = undefined;
  room = undefined;
  accounted = 0;
  const ticks = Math.min(config.profileLimit, Math.floor(memory.profileTicks || 0));
  if (!(ticks > 0)) return;
  memory.profileTicks = ticks - 1;
  if (!cpu.profile || cpu.profile.to !== Game.time - 1 || cpu.profile.ticks >= config.profileLimit || !cpu.profile.remaining) {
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
  if (name==='defense-dispatch')return 'defenseDispatch';
  if (['defense','defender','evacuation','spawn-guard'].includes(name)) return 'defense';
  if (['layout','perimeter-migration','envelope','planning'].includes(name)) return 'planning';
  if (['visual','sign','reporting','pixels'].includes(name)) return 'reporting';
  // Keep distinct guard labels for budget, growth, funding, keeper, industry,
  // campaign, passage, remote evaluation and economic observation.
  return name;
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

/** @typedef {keyof typeof config.intervals} Category */
/** Deterministic slots retain the existing infrastructure phase. Other
 * categories rotate independently. No stored tick counter per room.
 * @param {Category} category @param {string} [name] */
function phase(category,name) {
  const period=config.intervals[category];
  if(!name)return category==='regional' ? Math.floor(period/3) : category==='ranking' ? Math.floor(period*2/3) : 0;
  const {x,y}=require('territory.policy').coordinates(name);
  // Independent slopes keep neighboring relief, investment and building
  // jobs from repeatedly sharing the same phase.
  if(category==='relief')return ((x-3*y)%period+period)%period;
  if(category==='investment')return ((11*x+y)%period+period)%period;
  if(category==='planning')return (period-Math.abs(x*31+y)%period)%period;
  let hash=0;
  for(let i=0;i<category.length;i++)hash=(hash*31+category.charCodeAt(i))>>>0;
  return ((hash+x*31+y*17)%period+period)%period;
}
/** @param {Category} category @param {string} [name] */
function slot(category,name){
  return Game.time%config.intervals[category]===phase(category,name);
}
/** Earliest matching slot no earlier than the supplied tick.
 * @param {Category} category @param {string|undefined} name @param {number} tick */
function next(category,name,tick){
  const period=config.intervals[category];
  return tick+(phase(category,name)-tick%period+period)%period;
}

// Counts since global reset. Only optional profiling samples CPU or serializes
// timing totals. Scheduled timings are inclusive and separate from the ledger.
/** @typedef {{executions:number,last?:number,next?:number,forced:number,reason?:string,deferred:number,interval:number}} Activity */
/** @type {Map<string,Activity>} */
const activity=new Map();
let since=0;
/** @param {string} key */
function stats(key){
  let row=activity.get(key);
  if(!row){
    if(activity.size>=1024)activity.delete(activity.keys().next().value || '');
    const category=/** @type {Category} */(key.split(':')[0]);
    row={interval:config.intervals[category] || 1,executions:0,forced:0,deferred:0};
    activity.set(key,row);
  }
  return row;
}
/** @template T @param {string} key @param {()=>T} action @param {string} [force] @param {number} [eligible] */
function track(key,action,force,eligible){
  const row=stats(key);
  row.executions++;
  row.last=Game.time;
  row.next=eligible ?? Game.time+row.interval;
  if(force){row.forced++;row.reason=force;}
  const p=profile;
  if(!p)return action();
  const samples=p.jobs ||= {};
  const sample=samples[key] ||= {count:0,cpu:0};
  sample.count++;
  const start=Game.cpu.getUsed();
  try{return action();}finally{sample.cpu+=Game.cpu.getUsed()-start;}
}

/** A due job keeps its first wait tick even across resets. One overdue
 * job can borrow a slice. Never override the bucket or emergency reserve.
 * @param {BotMemory} memory */
function scheduler(memory) {
  if (!memory.cpu) throw new Error('CPU budget not initialized');
  const cpu=memory.cpu;
  const prior = cpu.deferred;
  cpu.deferred = {};
  const aged = Object.keys(prior).filter(k => Game.time - prior[k].since >= config.maxDeferral)
    .sort((a,b) => prior[a].since - prior[b].since || a.localeCompare(b));
  // A market bid held at the stricter early ceiling cannot block late work.
  const oldest=aged[0];
  const late=aged.find(k=>k!=='market'&&k!=='regional');
  let borrowed=false;
  /** @param {string} job @param {(allowed:()=>boolean)=>void} run
   * @param {string} [force] @param {number} [eligible] @param {boolean} [early] */
  function schedule(job, run, force, eligible, early=false) {
    const start = Game.cpu.getUsed();
    const ceiling=Math.min(Game.cpu.tickLimit-config.emergencyCpu,early?Game.cpu.limit*config.optionalCpuFraction:Infinity);
    const borrow=!borrowed && (job===oldest || !early && job===late);
    const limit = Math.min(ceiling, borrow ? Math.max(cpu.target, start + config.overdueCpu) : cpu.target);
    const allowed = () => Game.cpu.bucket >= config.minimumBucket && Game.cpu.getUsed() < limit;
    if (!allowed()) {
      const row=stats(job);
      row.deferred++;
      row.next=Game.time+1;
      cpu.deferred[job] = {since:prior[job]?.since ?? Game.time,force:force || prior[job]?.force,
        reason:Game.cpu.bucket < config.minimumBucket ? 'LOW_BUCKET' : start >= Game.cpu.tickLimit-config.emergencyCpu ? 'TICK_LIMIT' : 'ROOM_BUDGET'};
      return false;
    }
    if(start>=cpu.target)borrowed=true;
    track(job,()=>run(allowed),force || prior[job]?.force,eligible);
    return true;
  }
  /** @param {Category} category @param {string|undefined} name
   * @param {(allowed:()=>boolean)=>void} run @param {string} [force] */
  schedule.periodic=function(category,name,run,force){
    const job=name?category+':'+name:category;
    const last=cpu.last?.[job];
    const period=config.intervals[category];
    const early=category==='regional'||category==='market';
    const due=last!==undefined && !name ? Game.time-last>=period : slot(category,name);
    if(!force&&!prior[job]&&!due)return;
    // Spread regional decisions even after prolonged bucket recovery.
    if(!name && Object.values(cpu.last||{}).includes(Game.time)){
      cpu.deferred[job]={since:prior[job]?.since??Game.time,reason:'REGIONAL_SLOT',force:force||prior[job]?.force};
      const row=stats(job);
      row.deferred++;row.next=Game.time+1;
      return false;
    }
    const eligible=name?next(category,name,Game.time+1):Game.time+period;
    if(!schedule(job,run,force,eligible,early))return false;
    if(!name)(cpu.last ||= {})[job]=Game.time;
    return true;
  };
  return schedule;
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

/** Detect topology and mission changes, never per-transfer stock noise.
 * Keep one compact signature. The caller already sorts owned rooms.
 * @param {BotMemory} memory @param {ColonySnapshot[]} colonies */
function changes(memory,colonies){
  const cpu=memory.cpu;
  if(!cpu)return;
  const scope=colonies.map(c=>c.room.name+'/'+c.controller.level+'/'+c.spawns.length).join(',');
  const mission=memory.claimMission?.id || '';
  const reason=cpu.scope!==undefined && cpu.scope!==scope ? 'COLONY_CHANGE' :
    cpu.mission!==undefined && cpu.mission!==mission ? 'MISSION_CHANGE' : undefined;
  cpu.scope=scope;
  cpu.mission=mission;
  if(reason)cpu.pending=reason;
  if(cpu.pending && Game.time-(cpu.changed ?? -Infinity)>=config.intervals.assessment){
    cpu.changed=Game.time;
    const pending=cpu.pending;
    delete cpu.pending;
    return pending;
  }
}

function report() {
  const m = Memory.enclave;
  if (!m?.cpu) return;
  const s = m.samples, last = s[s.length-1];
  const schedule=Object.fromEntries(Array.from(activity,([key,row])=>{
    const p=m.cpu?.profile,sample=p?.jobs?.[key];
    return [key,{...row,perExecution:sample ? sample.cpu/sample.count : null,
      perTick:sample && p ? sample.cpu/p.ticks : null}];
  }));
  // Console only. RawMemory is the most recently loaded serialized input.
  const memoryChars=typeof RawMemory==='undefined'?undefined:RawMemory.get().length;
  const heapBytes=Game.cpu.getHeapStatistics?.().used_heap_size;
  return {...m.cpu, schedule, since, memoryChars, heapBytes, intervals:config.intervals, tick:last?.tick, actual:last?.cpu, ticks:s.length,
    average:s.length ? s.reduce((n,x)=>n+x.cpu,0)/s.length : null,
    bucket:last?.bucket, bucketChange:last ? last.bucket-s[0].bucket : null};
}
/** One heap entry per operation and room. Never retain a game object,
 * Memory reference or closure. Changed inputs take precedence over cadence.
 * @template T @param {Category} category */
function derived(category){
  /** @type {Map<string,{key:string,value:T,next:number}>} */
  const entries=new Map();
  /** @param {string} name @param {string} key @param {()=>T} calculate @param {string} change */
  return function read(name,key,calculate,change){
    const saved=entries.get(name);
    if(saved && saved.key===key && Game.time<saved.next)return saved.value;
    const eligible=next(category,name,Game.time+1);
    const reason=!saved?'COLD':saved.key!==key?change:undefined;
    const value=track(category+':'+name,calculate,reason,eligible);
    if(entries.size>=81 && !saved)entries.clear();
    entries.set(name,{key,value,next:eligible});
    return value;
  };
}

module.exports = {derived, target, begin, measure, changes, phase, slot, next, track, scheduler, finish, report};
