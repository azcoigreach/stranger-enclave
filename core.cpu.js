'use strict';

const config = require('core.config');
const history = require('reporting.cpu');
const version = require('version');
let ownedRooms = 0;

/** @param {number} owned */
function target(owned) {
  return Math.min(Game.cpu.limit, config.baseCpu + config.cpuPerRoom * owned);
}

/** @type {CpuProfile | undefined} */
let profile;
/** @type {string | undefined} */
let room;
let accounted = 0;

/** Tick-local candidates. Only the hottest rows survive serialization.
 * @type {Map<string,ActorSample>} */
const candidates=new Map();
/** @type {Creep|undefined} */
let currentActor;
let scope='shared';

/** @param {ActorSample} r */
function identity(r){return JSON.stringify([r.actor,r.role,r.room,r.caller,r.kind]);}

/** @param {string} kind @param {string} caller @param {Creep} [creep] @param {string} [origin] */
function sample(kind,caller,creep=currentActor,origin){
  const actor=creep?.name || '(shared)', role=creep?.memory.role || 'shared';
  const location=creep?.room.name || origin || room || '(shared)';
  if(profile?.actorRoom && profile.actorRoom!==location)return;
  const source=scope+'/'+caller;
  const key=JSON.stringify([actor,role,location,source,kind]);
  let row=candidates.get(key);
  if(!row){
    row={actor,role,room:location,caller:source,kind,calls:0,cpu:0,ops:0,opsSamples:0,incomplete:0,hits:0,repeated:0};
    candidates.set(key,row);
  }
  return row;
}

/** Timed like any nested section. Bookkeeping stays outside the measured call.
 * @template T
 * @param {string} kind @param {string} caller @param {()=>T} action
 * @param {()=>string} [signature] @param {Creep} [creep]
 * @param {(result:T)=>boolean} [failed] @param {string} [origin] */
function probe(kind,caller,action,signature,creep,failed,origin){
  if(!profile)return action();
  const before=Game.cpu.getUsed(), children=accounted;
  const row=sample(kind,caller,creep,origin);
  try{
    const result=measure(kind,action,false,row);
    if(!row)return result;
    const value=/** @type {{ops?:number,incomplete?:boolean}|null} */(result);
    if(typeof value?.ops==='number'){row.ops+=value.ops;row.opsSamples++;}
    const incomplete=failed?failed(result):typeof result==='number'?result<0:!!value?.incomplete;
    if(incomplete){
      row.incomplete++;
      const key=signature?.();
      if(key && key.length<=config.failureKeyLimit){
        if(row.lastFailure===key)row.repeated++;
        row.lastFailure=key;
      }else delete row.lastFailure;
    }else delete row.lastFailure;
    return result;
  }finally{
    const after=Game.cpu.getUsed();
    const extra=after-before-(accounted-children);
    profile.overhead+=extra;
    accounted+=extra;
  }
}

/** Cache reuse does not count as a new path search.
 * @param {string} kind @param {string} caller @param {Creep} [creep] @param {string} [origin] */
function hit(kind,caller,creep,origin){
  if(!profile)return;
  const before=Game.cpu.getUsed();
  const row=sample(kind,caller,creep,origin);
  if(row){row.hits++;delete row.lastFailure;}
  const elapsed=Game.cpu.getUsed()-before;
  profile.overhead+=elapsed;
  accounted+=elapsed;
}

/** @param {RoomPosition} p */
function point(p){return p.roomName+'/'+p.x+'/'+p.y;}

/** Arm for at most 100 ticks, retaining sums and bounded diagnostics across resets.
 * The first read includes module startup and lazy Memory parsing.
 * @param {BotMemory} memory @param {number} owned */
function begin(memory, owned) {
  const cpu = memory.cpu ||= {target:0, deferred:{}};
  if(!since)since=Game.time;
  ownedRooms = owned;
  cpu.target = target(owned);
  profile = undefined;
  room = undefined;
  accounted = 0;
  candidates.clear();
  currentActor=undefined;
  scope='shared';
  const ticks = Math.min(config.profileLimit, Math.floor(memory.profileTicks || 0));
  if (!(ticks > 0)) return;
  memory.profileTicks = ticks - 1;
  const selected=memory.profileRoom;
  const actorRoom=typeof selected==='string' && selected.length<=16 && /^[WE]\d+[NS]\d+$/.test(selected)?selected:undefined;
  const shard = Game.shard?.name ?? 'unknown';
  const last = cpu.profile;
  if (!last || last.to !== Game.time - 1 || last.ticks >= config.profileLimit || !last.remaining ||
      last.version !== version || last.actorRoom !== actorRoom || last.shard !== shard) {
    // Move the last finished report only when replacing it. A cancelled run
    // must not displace the most recent complete one.
    if (last?.complete) cpu.previousProfile = last;
    profile = {version, shard, complete:false, actorRoom, from:Game.time, to:Game.time-1,
      ticks:0, remaining:0, shared:{}, rooms:{}, total:0, overhead:0, unattributed:0};
    cpu.profile = profile;
  } else {
    profile = last;
  }
  profile.remaining = ticks - 1;
  accounted = Game.cpu.getUsed();
  profile.shared.init = (profile.shared.init || 0) + accounted;
  const before=accounted;
  for(const row of profile.actors || [])candidates.set(identity(row),{...row});
  accounted=Game.cpu.getUsed();
  profile.overhead+=accounted-before;
}

/** @param {string} key */
function section(key) {
  const offset=key.indexOf(':');
  const name=offset<0?key:key.slice(0,offset),id=offset<0?'':key.slice(offset+1);
  scope=name;
  const actor = currentActor = id ? Game.creeps[id] : undefined;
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
 * @template T @param {string} key @param {()=>T} fn @param {boolean} [guard] @param {ActorSample} [sampleRow] */
function measure(key, fn, guard = false, sampleRow) {
  const p = profile;
  if (!p) return fn();
  const before = Game.cpu.getUsed(), previous = room, children = accounted;
  const previousActor=currentActor, previousScope=scope;
  const label = guard ? section(key) : key;
  const row = room ? (p.rooms[room] ||= {}) : p.shared;
  const start = Game.cpu.getUsed();
  try { return fn(); }
  finally {
    const end = Game.cpu.getUsed();
    const elapsed=end-start-(accounted-children);
    row[label]=(row[label]||0)+elapsed;
    if(sampleRow){sampleRow.cpu+=elapsed;sampleRow.calls++;}
    currentActor=previousActor;
    scope=previousScope;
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

// Counts and the last admission cost live on the heap. Only optional
// profiling serializes job timing totals. Job costs overlap the ledger.
/** @typedef {{executions:number,last?:number,lastCpu?:number,next?:number,forced:number,reason?:string,deferred:number,interval:number}} Activity */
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
  const cfg=config.pressure;
  const pressure=cpu.pressure ||= {average:0,early:cfg.earlyFloor,tail:cfg.reserveFloor,suppressed:false};
  const limitRatio=pressure.suppressed?cfg.visualResume:cfg.visualCutoff;
  const bucketFloor=pressure.suppressed?cfg.bucketResume:cfg.bucketCutoff;
  pressure.suppressed=pressure.average>=cpu.target*limitRatio || Game.cpu.bucket<bucketFloor;
  const beginEarly=Game.cpu.getUsed();
  let earlyOptional=0,reportStart=0;
  // Only unfinished mandatory phases contribute to admission reserves.
  let reserve=pressure.early+pressure.tail;
  cpu.deferred = {};
  const aged = Object.keys(prior).filter(k => !k.startsWith('visual:') && Game.time - prior[k].since >= config.maxDeferral)
    .sort((a,b) => prior[a].since - prior[b].since || a.localeCompare(b));
  // A market bid held at the stricter early ceiling cannot block late work.
  const oldest=aged[0];
  const late=aged.find(k=>k!=='market'&&k!=='regional');
  let borrowed=false;
  /** @param {string} job @param {(allowed:()=>boolean)=>void} run
   * @param {string} [force] @param {number} [eligible] @param {boolean} [early] */
  function schedule(job, run, force, eligible, early=false) {
    const start = Game.cpu.getUsed();
    const visual=job.startsWith('visual:');
    const hard=Game.cpu.tickLimit-config.emergencyCpu-reserve;
    const ceiling=Math.min(hard,early?Game.cpu.limit*config.optionalCpuFraction:Infinity);
    const borrow=!visual && !borrowed && (job===oldest || !early && job===late);
    const normal=cpu.target-reserve;
    const soft=visual?cpu.target*cfg.visualCutoff-reserve:normal;
    const limit=Math.min(ceiling,borrow ? Math.max(normal,start+config.overdueCpu) : soft);
    const allowed=()=>Game.cpu.bucket>=config.minimumBucket && !(visual&&pressure.suppressed) && Game.cpu.getUsed()<limit;
    const row=stats(job);
    if (!allowed()) {
      row.deferred++;
      row.next=Game.time+1;
      cpu.deferred[job] = {since:prior[job]?.since ?? Game.time,force:force || prior[job]?.force,
        reason:Game.cpu.bucket<config.minimumBucket ? 'LOW_BUCKET' : start>=hard ? 'TICK_LIMIT' :
          visual&&pressure.suppressed ? 'VISUAL_PRESSURE' : start>=cpu.target ? 'ROOM_BUDGET' :
          early&&start>=Game.cpu.limit*config.optionalCpuFraction ? 'EARLY_LIMIT' :
          visual&&start>=soft ? 'VISUAL_LIMIT' : 'MANDATORY_RESERVE'};
      return false;
    }
    if(borrow && start+config.overdueCpu>normal)borrowed=true;
    const before=Game.cpu.getUsed();
    const reason=force || prior[job]?.force;
    row.reason=reason || (borrow&&start>=normal?'OVERDUE':prior[job]?'RETRY':'DUE');
    try{track(job,()=>run(allowed),reason,eligible ?? Game.time+1);}
    finally{
      row.lastCpu=Game.cpu.getUsed()-before;
      if(early)earlyOptional+=row.lastCpu;
    }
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
  /** The offset is only a starting point. Draw up to one full cycle of
   * the current plan, even if its contents have changed since the last tick.
   * @param {string} name @param {(allowed:()=>boolean,offset:number)=>number|undefined} draw */
  schedule.visual=(name,draw)=>{
    const key='visual:'+name;
    const previous=prior[key];
    /** @type {number|undefined} */
    let cursor;
    if(!schedule(key,allowed=>{cursor=draw(allowed,previous?.cursor ?? 0);})){
      if(previous?.cursor!==undefined)cpu.deferred[key].cursor=previous.cursor;
      return;
    }
    if(cursor!==undefined){
      cpu.deferred[key]={since:previous?.since ?? Game.time,reason:'VISUAL_PARTIAL',cursor};
      stats(key).deferred++;
    }
  };
  schedule.late=()=>{
    const measured=Game.cpu.getUsed()-beginEarly-earlyOptional;
    pressure.early=Math.max(cfg.earlyFloor,measured,pressure.early*cfg.reserveDecay);
    reserve=pressure.tail;
  };
  schedule.reporting=()=>{reportStart=Game.cpu.getUsed();};
  schedule.cosmetics=()=>{
    pressure.tail=Math.max(cfg.reserveFloor,Game.cpu.getUsed()-reportStart,pressure.tail*cfg.reserveDecay);
    reserve=cfg.reserveFloor;
  };
  return schedule;
}

/** @param {BotMemory} memory @param {number} creeps @param {number} [endCount] */
function finish(memory, creeps = 0, endCount = creeps) {
  const profiled = !!profile;
  if(profile){
    const start=Game.cpu.getUsed();
    const ranked=Array.from(candidates.entries()).sort(([a,x],[b,y])=>
      y.cpu-x.cpu || y.calls-x.calls || (a<b?-1:a>b?1:0));
    if(ranked.length>config.actorLimit)profile.truncated=true;
    profile.actors=ranked.slice(0,config.actorLimit).map(([,row])=>row);
    candidates.clear();
    const cost=Game.cpu.getUsed()-start;
    profile.overhead+=cost;
    accounted+=cost;
  }
  const used = Game.cpu.getUsed();
  if (profile) {
    // Only finish commits a measurement. A timeout leaves a discontinuity.
    profile.to = Game.time;
    profile.ticks++;
    profile.complete = profile.remaining === 0;
    profile.total += used;
    profile.unattributed += used - accounted;
    profile = undefined;
  }
  const pressure=memory.cpu?.pressure;
  if(pressure)pressure.average=pressure.average>0?
    pressure.average+(used-pressure.average)*config.pressure.smoothing:used;
  const sample = memory.samples[memory.samples.length - 1];
  if (sample?.tick === Game.time) sample.cpu = used;
  if (memory.cpu) history.record(memory.cpu, used, ownedRooms, creeps,
    memory.pixels?.lastGenerated === Game.time, profiled, endCount);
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
    const waiting=m.cpu?.deferred[key];
    return [key,{...row,age:waiting?Game.time-waiting.since:0,
      reason:waiting?.reason ?? row.reason,perExecution:sample ? sample.cpu/sample.count : null,
      perTick:sample && p?.ticks ? sample.cpu/p.ticks : null}];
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

module.exports = {probe, hit, point, derived, target, begin, measure, changes, phase, slot, next, track, scheduler, finish, report};
