'use strict';
const threat=require('defense.threat');
const movement=require('defense.movement');
const territory=require('territory.policy');
const CLEAR_TICKS=25,MAX_SPAWNS=require('core.config').defense.maxSpawns;

// A WORK-only dismantler can damage an owned terminal without fighting creeps.
/** @param {string} name @param {CombatProfile} profile */
function threatensRoom(name,profile){
  const room=Game.rooms[name];
  return threat.armedProfile(profile) || Boolean(room?.controller?.my && profile.dismantle>0 &&
    room.find(FIND_STRUCTURES).some(s=>"my" in s&&s.my&&s.pos.getRangeTo(profile.x,profile.y)<=1));
}

/** One bounded incident per defended room. Cleared records are reused; they do not
 * retain historical arrays. Invisible rooms never silently become safe.
 * @param {ColonySnapshot[]} colonies @param {BotMemory} memory */
function update(colonies,memory){
  const state=memory.defense||(memory.defense={tick:Game.time,rooms:{}});state.tick=Game.time;
  const wanted=new Set(colonies.map(c=>c.room.name));
  for(const c of colonies){const e=memory.colonies[c.room.name]?.expansion;
    for(const op of e?.remotes||(e?.remote?[e.remote]:[]))if(!op.retiring)wanted.add(op.room);
  }
  for(const creep of Object.values(Game.creeps))if(creep.my!==false&&creep.memory.home&&creep.memory.role!=='scout')wanted.add(creep.room.name);
  for(const name of [...wanted].sort()){
    if(!territory.contains(name,memory.block))continue;
    const info=memory.intel[name],old=state.rooms[name];
    if(info?.lastSeen===Game.time&&info.hostiles?.some(p=>threatensRoom(name,p))){
      if(!old||old.mode==='clear')state.rooms[name]={since:Game.time,lastThreat:Game.time,mode:'evacuate',reason:'ASSESSING',
        assigned:[],roster:[],spawned:0,spent:0,losses:0,clearance:'25_CONSECUTIVE_SAFE_OBSERVATIONS',fallbacks:[]};
      const s=state.rooms[name];s.lastThreat=Game.time;delete s.clearSince;delete s.lastClear;
    }
  }
  const busy=new Set();
  const rooms=Object.keys(state.rooms).filter(n=>territory.contains(n,memory.block)).sort((a,b)=>{
    const owned=(/** @type {string} */ n)=>Number(memory.intel[n]?.kind==='owned');
    const income=(/** @type {string} */ n)=>colonies.reduce((sum,c)=>sum+(memory.colonies[c.room.name]?.expansion?.remotes||[])
      .filter(o=>o.room===n&&!o.retiring).reduce((v,o)=>v+(o.deliverySample?.rate||o.netIncome||0),0),0);
    return owned(b)-owned(a)||income(b)-income(a)||a.localeCompare(b);
  });
  // Clear the prior tick's proposals before enumerating sponsors. A fault in
  // one room cannot reissue stale requests from rooms still awaiting review.
  for(const name of rooms){
    delete state.rooms[name].request;delete state.rooms[name].requests;
  }
  delete state.guardRequest;
  for(const name of rooms){
    const s=state.rooms[name],info=memory.intel[name],profiles=info?.hostiles||[];
    const owned=Game.rooms[name]?.controller?.my;
    const waiting=owned?'hold':'escort', waitingReason=owned?'HOLD_UNTIL_COVERED':'WITHDRAW_UNTIL_COVERED';
    if(s.mode==='clear')continue;
    const last=s.focus?.id;
    delete s.focus;delete s.rejected;delete s.arrivals;delete s.coordinated;delete s.rally;
    s.age=Game.time-s.lastThreat;s.assigned=[];s.fallbacks=[];delete s.eta;delete s.contactIn;
    for(const entry of s.roster){
      if(entry.lost)continue;
      const creep=Game.creeps[entry.name],pending=Object.values(Game.spawns).some(p=>p.spawning?.name===entry.name);
      if(!creep&&!pending&&Game.time>entry.readyAt+5){entry.lost=true;s.losses++;}
    }
    const username=colonies[0]?.controller.owner?.username||Object.values(Game.creeps).find(c=>c.owner)?.owner.username||'';
    const colony=colonies.find(c=>c.room.name===name);
    if(info?.lastSeen===Game.time&&!profiles.some(p=>threatensRoom(name,p))&&!info.npc&&(!info.owner||info.owner===username)&&
      (!info.reservation||info.reservation===username||(info.reservationUntil||0)<=Game.time)){
      if(s.lastClear!==Game.time-1)s.clearSince=Game.time;
      s.lastClear=Game.time;

      // Fighters already on scene can finish an engagement without restarting the clearance clock.
      if(profiles.length)s.assigned=Object.values(Game.creeps).filter(c=>c.memory.role==='defender' &&
        c.memory.defenseRoom===name && c.room.name===name && !c.spawning &&
        !threat.needsRecovery(c,threat.profile(c),profiles)).map(c=>c.name).sort();
      // Let a winning local engagement finish. Never renew spending for an
      // unarmed survivor or keep responders here indefinitely.
      if(colony&&profiles.length)s.focus=require('defense.focus').assess(colony,profiles,last).ranked[0].focus;
      const clearing=Game.time-(s.clearSince??Game.time);
      const finishing=s.focus&&s.assigned.length&&profiles.some(p=>p.heal&&p.hits<p.maxHits);
      if(clearing>=CLEAR_TICKS&&(!finishing||clearing>=CLEAR_TICKS*2)){
        s.mode='clear';s.reason='FRESH_SAFE_ROUTE';info.unsafeUntil=0;s.assigned=[];delete s.focus;continue;
      }
      s.mode=waiting;s.reason='VERIFYING_CLEARANCE';continue;
    }
    delete s.clearSince;delete s.lastClear;
    if(!info||info.lastSeen!==Game.time){s.mode='evacuate';s.reason='AWAIT_FRESH_VISION';continue;}
    s.mode=owned?'hold':'evacuate';s.reason='NO_AFFORDABLE_COUNTER';
    if(info.npc||profiles.some(p=>p.kind==='keeper')){s.reason='UNSUPPORTED_NPC';continue;}
    if(info.owner&&info.owner!==username){s.reason='FOREIGN_OWNERSHIP';continue;}

    const civilians=require('colony.snapshot').present(name).filter(c=>c.memory.home&&c.memory.role!=='defender');
    s.contactIn=civilians.length&&profiles.length?Math.min(...civilians.flatMap(c=>profiles.map(p=>{
      const range=Math.max(Math.abs(c.pos.x-p.x),Math.abs(c.pos.y-p.y));
      return p.move?Math.max(0,range-(p.ranged?3:1)):range<=(p.ranged?3:1)?0:CREEP_LIFE_TIME;
    }))):CREEP_LIFE_TIME;
    if(colony&&owned&&profiles.length){
      const cpu=require('core.cpu');
      const assessment=cpu.measure('defenseAssessment',()=>require('defense.focus').assess(colony,profiles,last));
      const {focus,p}=assessment.ranked[0];
      s.focus=focus;
      if(focus.kill!==null){
        // A healer can now be killable as its HEAL parts break. Don't spend
        // that whole window on it if local cover can stop the attack sooner.
        const danger=!focus.danger&&focus.kill>1&&assessment.ranked.find(r=>
          r.focus.danger>=4&&!r.focus.protected&&r.focus.kill===null&&r.focus.fire>0);
        if(danger){
          const trial={...s,assigned:[],focus:danger.focus};
          const deadline=focus.kill;
          cpu.measure('defenseCoordination',()=>require('defense.regional').plan(
            colony,colonies,memory,busy,trial,danger.focus,danger.p,profiles,username,deadline));
          if(trial.coordinated){Object.assign(s,trial);continue;}
        }
        s.mode='tower';s.reason=assessment.holds?'TOWERS_SUFFICIENT':'FOCUS_EXPOSED_TARGET';continue;
      }
      cpu.measure('defenseCoordination',()=>require('defense.regional').plan(colony,colonies,memory,busy,s,focus,p,profiles,username));
      continue;
    }
    const hostiles=Game.rooms[name]?.find(FIND_HOSTILE_CREEPS)||[];
    const target=threat.targets(hostiles,Game.rooms[name])[0];if(!target)continue;
    const available=Object.values(Game.creeps).filter(c=>c.memory.role==='defender'&&!c.spawning&&!busy.has(c.name)&&
      (!c.memory.defenseRoom||c.memory.defenseRoom===name||state.rooms[c.memory.defenseRoom]?.mode==='clear')&&
      (c.memory.home===name||!state.rooms[c.memory.home||'']||state.rooms[c.memory.home||''].mode==='clear'));
    const reuse=available.map(c=>{
      const own=threat.profile(c);
      const local=memory.intel[c.room.name]?.hostiles||[];
      if(threat.needsRecovery(c,own,local)||!threat.holds(own,profiles,0))return {c,own,travel:Infinity};
      const path=movement.path(c.pos,target.pos,1,memory,username,true,false,undefined,undefined,false,c);
      const travel=path?Math.max(path.path.length,Math.ceil(path.cost/2)):Infinity;
      return {c,own,travel};
    }).filter(({own,travel})=>Number.isFinite(travel)&&threat.holds(own,profiles,travel))
      .sort((a,b)=>a.travel-b.travel||a.c.name.localeCompare(b.c.name))[0];
    if(reuse){
      reuse.c.memory.defenseRoom=name;s.assigned=[reuse.c.name];busy.add(reuse.c.name);s.eta=reuse.travel;
      s.mode=reuse.travel<=s.contactIn?'intercept':waiting;s.reason=reuse.travel<=s.contactIn?'EXISTING_COVER':waitingReason;continue;
    }
    const pending=s.roster.filter(r=>!r.lost&&(Game.creeps[r.name]?.spawning||Object.values(Game.spawns).some(p=>p.spawning?.name===r.name)||!Game.creeps[r.name]&&Game.time<=r.readyAt+5));
    if(pending.length){s.assigned=pending.map(r=>r.name);s.mode=waiting;s.reason='REINFORCEMENT_SPAWNING';continue;}
    if(s.spawned>=MAX_SPAWNS||Game.time-s.since>CREEP_LIFE_TIME){s.reason='INCIDENT_BUDGET_EXHAUSTED';continue;}
    // Remote escorts still require a standalone counter. Travel only reduces survival time. No route can rescue a body that fails at zero range.
    // Re-evaluate on every observation, including damage to hostile healing parts.
    const minimum=threat.bodyFor(Math.max(0,...colonies.map(c=>c.room.energyCapacityAvailable)),profiles,0);
    const minimumCost=minimum?threat.cost(minimum):Infinity;
    /** @type {Record<string,string>} */
    const rejected=s.rejected={};
    for(const source of colonies.slice().sort((a,b)=>Number(b.room.name===name)-Number(a.room.name===name)||a.room.name.localeCompare(b.room.name))){
      const home=source.room.name;
      if(home!==name&&source.hostiles.some(threat.armed)){rejected[home]=s.reason='HOME_DEFENSE_FIRST';continue;}
      if(busy.has(home)){rejected[home]='COMMITTED';continue;}
      if(source.room.energyCapacityAvailable<minimumCost){rejected[home]='INSUFFICIENT_FIREPOWER';continue;}
      if(source.room.energyAvailable<minimumCost){rejected[home]='INSUFFICIENT_ENERGY';continue;}
      const spawn=source.spawns.find(p=>!p.spawning&&p.isActive?.()!==false);
      if(!spawn){rejected[home]='NO_IDLE_SPAWN';continue;}
      const path=movement.path(spawn.pos,target.pos,1,memory,username,true);
      if(!path){rejected[home]='NO_ROUTE';continue;}
      const travel=Math.max(path.path.length,Math.ceil(path.cost/2));
      const body=threat.bodyFor(source.room.energyAvailable,profiles,travel);
      if(!body){rejected[home]='NO_VIABLE_COMBINATION';continue;}
      const eta=travel+body.length*CREEP_SPAWN_TIME;
      if(threat.strength(profiles).ttl<=eta+require('core.config').defense.usefulTicks){rejected[home]='TOO_LATE';s.reason='TOO_LATE_TO_REINFORCE';continue;}
      if(s.spent+threat.cost(body)>source.room.energyCapacityAvailable*MAX_SPAWNS){s.reason='INCIDENT_BUDGET_EXHAUSTED';continue;}
      s.request={role:'defender',body,priority:2.5,reason:'ROOM_DEFENSE',targetRoom:name,defenseRoom:name,sponsor:home,eta};
      s.eta=eta;s.mode=eta<=s.contactIn?'intercept':waiting;s.reason=eta<=s.contactIn?'TIMELY_REINFORCEMENT':waitingReason;
      busy.add(home);break;
    }
  }
  for(const name of rooms){
    const s=state.rooms[name];
    if(s.mode!=='clear'||s.progress||s.shots)require('defense.coverage').observe(s,name,memory);
  }
  state.guardRequest=require('defense.guard').plan(colonies,memory);
}
/** All intents still pass through economy.spawn. Critical miners and first
 * transport win, followed by defense before optional consumers/expansion.
 * @param {ColonySnapshot} colony @param {BotMemory} memory @returns {SpawnRequest|null} */
function request(colony,memory){
  if(memory.defense?.tick!==Game.time)return null;
  const home=colony.room.name;
  for(const incident of Object.values(memory.defense.rooms)){
    if(incident.rejected?.[home])continue;
    if(incident.request?.sponsor===home)return incident.request;
    const extra=incident.requests?.find(r=>r.sponsor===home);
    if(extra)return extra;
  }
  return memory.defense.guardRequest?.sponsor===home?memory.defense.guardRequest:null;
}
/**
 * The selected recruits form one viable team. If one cannot spawn, do not
 * buy the other half alone. Keep failed proposals for the console until
 * the next assessment. Accepted names are already off this list and stay paid.
 * @param {SpawnRequest} order @param {BotMemory} memory @param {string} reason
 */
function reject(order,memory,reason){
  if(!order.defenseRoom||!order.sponsor||memory.defense?.tick!==Game.time)return;
  const s=memory.defense.rooms[order.defenseRoom];
  if(!s)return;
  const pending=s.requests||(s.request?[s.request]:[]);
  if(!pending.some(r=>r.sponsor===order.sponsor))return;
  const rejected=s.rejected||={};
  for(const r of pending)if(r.sponsor)
    rejected[r.sponsor]=r.sponsor===order.sponsor?reason:'PARTNER_UNAVAILABLE';
  delete s.eta;
}
/** Account only accepted spawn intents, never failed attempts. @param {SpawnRequest} request @param {string} name @param {BotMemory} memory */
function spawned(request,name,memory){
  const s=memory.defense?.rooms[request.defenseRoom||''];if(!s||s.roster.some(r=>r.name===name))return;
  s.spawned++;s.spent+=threat.cost(request.body);s.roster.push({name,body:request.body,sponsor:request.sponsor,readyAt:Game.time+request.body.length*CREEP_SPAWN_TIME});
  s.assigned.push(name);
  if(request.eta!==undefined){
    (s.arrivals||={})[name]=request.eta;
    (s.progress||={})[name]={phase:'spawning',tick:Game.time,expectedAt:Game.time+request.eta};
  }
  if(s.requests)s.requests=s.requests.filter(r=>r.sponsor!==request.sponsor);
  delete s.request;
  if(s.requests?.length)s.request=s.requests[0];
}
module.exports={update,request,spawned,reject};
