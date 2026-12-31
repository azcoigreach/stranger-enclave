'use strict';
const config=require('core.config').defense;
const force=require('defense.force');
const threat=require('defense.threat');
const movement=require('defense.movement');
const territory=require('territory.policy');
/** @typedef {import('defense.force').Member} Member */

/** Cached paths are estimates for stationary spawns only. Recheck transit,
 * visible obstructions and permissions. Moving fighters always route afresh.
 * @type {Map<string,{tick:number,travel:number,path:RoomPosition[],blocked?:string}>} */
const routes=new Map();

/** Only failed searches use a short backoff. Retry earlier on changed
 * corridor safety, exits, vision or visible construction/destruction.
 * @param {BotMemory} memory @param {string} user */
function accessibility(memory,user){
  return Object.keys(Game.rooms).sort().map(n=>{
    const room=Game.rooms[n];
    return [n,movement.safeTransit(n,memory,user),Game.map.getRoomStatus?.(n)?.status,
      ...Object.values(Game.map.describeExits(n)||{}),room.find(FIND_STRUCTURES).length].join('/');
  }).join('|');
}
/** @param {RoomPosition} from @param {RoomPosition} to @param {number} range
 * @param {BotMemory} memory @param {string} user @param {boolean} spawn @param {Creep} [actor] */
function travel(from,to,range,memory,user,spawn,actor){
  if(from.roomName===to.roomName&&from.inRangeTo(to,range))return 0;
  const key=[from.roomName,from.x,from.y,to.roomName,to.x,to.y,range,user].join('/');
  const old=spawn?routes.get(key):undefined;
  if(old?.blocked!==undefined&&Game.time-old.tick<config.blockedRetry&&old.blocked===accessibility(memory,user)){
    require('core.cpu').hit('tiles','defense.blocked',actor,from.roomName);
    return Infinity;
  }
  if(old&&old.blocked===undefined&&Game.time-old.tick<config.routeTicks){
    const names=new Set(old.path.map(p=>p.roomName));
    let previous=from.roomName;
    for(const n of names){
      if(previous!==n&&!Object.values(Game.map.describeExits(previous)||{}).includes(n)){
        routes.delete(key);break;
      }
      previous=n;
    }
    if(routes.has(key)&&[...names].every(n=>(n===from.roomName||n===to.roomName||movement.safeTransit(n,memory,user))&&
      require('territory.routes').transit(n,memory)&&!Game.rooms[n]?.find(FIND_STRUCTURES).some(s=>
        s.structureType!==STRUCTURE_ROAD&&s.structureType!==STRUCTURE_CONTAINER&&!(s.structureType===STRUCTURE_RAMPART&&s.my)&&
        old.path.some(p=>p.roomName===n&&p.x===s.pos.x&&p.y===s.pos.y)))){
      require('core.cpu').hit('tiles','defense.path',actor,from.roomName);
      return old.travel;
    }
  }
  const path=movement.path(from,to,range,memory,user,true,false,undefined,undefined,false,actor);
  const travel=path?Math.max(path.path.length,Math.ceil(path.cost/2)):Infinity;
  if(spawn){
    if(routes.size>=config.cacheSize)routes.clear();
    routes.set(key,{tick:Game.time,travel,path:path?.path||[],blocked:path?undefined:accessibility(memory,user)});
  }
  return travel;
}

/** @param {ColonySnapshot} source @param {string} target @param {Set<string>} busy @param {BotMemory} memory */
function availability(source,target,busy,memory){
  const home=source.room.name;
  if(busy.has(home))return 'COMMITTED';
  if(home!==target&&(source.hostiles.some(threat.armed)||memory.defense?.rooms[home]?.lastThreat===Game.time))return 'HOME_DEFENSE_FIRST';
  if(!source.spawns.some(p=>!p.spawning&&p.isActive?.()!==false))return 'NO_IDLE_SPAWN';
  const demand=require('economy.demand');
  const {viable,generalists,leadTime}=demand.localWorkforce(source);
  // A pending engineer, guard or other job cannot replace a generalist.
  // Visible births are already counted in the workforce snapshot.
  const pending=source.spawns.filter(p=>p.spawning&&p.isActive?.()!==false&&
    !Game.creeps[p.spawning.name]&&Memory.creeps[p.spawning.name]?.role==='bootstrap'&&
    Memory.creeps[p.spawning.name]?.home===home).length;
  if(viable+pending<2)return 'WORKFORCE_RECOVERY';
  const deadlines=generalists.map(c=>c.spawning?Infinity:(c.ticksToLive||0)-leadTime).sort((a,b)=>b-a);
  let window=pending>=2?Infinity:deadlines[1-pending];
  const record=memory.colonies[home];
  if(record&&demand.specialized(source)&&!require('colony.snapshot').assigned(home).some(c=>c.memory.evacuation?.room===home)){
    const preview={...source};
    const production=require('economy.production'),plan=demand.plan(preview,record);
    const local=production.request(preview,plan);
    if(local&&(local.priority<=2.5||source.controller.ticksToDowngrade<5000))return 'CRITICAL_REPLACEMENT';
    window=Math.min(window,production.replacementWindow(preview,plan));
  }
  // A second idle spawn protects a future deadline, never an existing
  // shortfall. Reconsider busy spawns only after the job actually finishes.
  if(window<=0)return 'CRITICAL_REPLACEMENT';
  const idle=source.spawns.filter(p=>!p.spawning&&p.isActive?.()!==false);
  return idle.length>1?Infinity:window;
}

/** @param {ColonySnapshot} colony @param {ColonySnapshot[]} colonies @param {BotMemory} memory
 * @param {Set<string>} busy @param {DefenseIncident} s @param {DefenseFocus} f @param {CombatProfile} target
 * @param {CombatProfile[]} foes @param {string} user
 * @param {number} [deadline] Compare a local intercept against a funded tower kill. */
function plan(colony,colonies,memory,busy,s,f,target,foes,user,deadline){
  const name=colony.room.name,pos=new RoomPosition(target.x,target.y,name);
  const incoming=foes.reduce((sum,p)=>sum+p.ranged+p.attack,0);
  const intercept=!target.ranged||!target.move||target.move<target.weight*2||
    colony.structures.some(t=>t.structureType===STRUCTURE_RAMPART&&t.my&&pos.inRangeTo(t,1));
  const towerUntil=Math.max(0,...f.towers.filter(t=>t.damage>0&&f.danger>=4)
    .map(t=>require('defense.focus').end(t)));
  const melee=intercept||towerUntil>0;
  /** @type {Member[]} */
  const existing=[];
  const viable=(/** @type {Member[]} */ team)=>force.wins(f,target,foes,team,deadline);
  /** @type {Record<string,string>} */
  const rejected=s.rejected={};
  /** @type {Record<string,number>} */
  const arrivals=s.arrivals={};
  if(f.protected){s.reason='TARGET_PROTECTED';return;}
  // Eliminate overwhelming healing before routing even a reusable defender.
  // Count spawn capacity optimistically here. The real budget, path, lifetime
  // and survival checks below can only reduce these upper bounds.
  const actors=Object.values(Game.creeps);
  if(!s.spawned&&f.heal&&f.towers.every(t=>!t.shots&&!t.incoming)){
    const upper=actors.reduce((n,c)=>{
      if(!['defender','spawnGuard'].includes(c.memory.role||''))return n;
      const p=threat.profile(c);
      return n+Math.max(p.ranged,p.attack);
    },0);
    /** @param {'energyAvailable'|'energyCapacityAvailable'} budget */
    const potential=budget=>colonies.map(c=>Math.max(0,...force.choices(c.room[budget],incoming,melee)
      .map(b=>Math.max(b.profile.ranged,b.profile.attack)))).sort((a,b)=>b-a)
      .slice(0,Math.max(0,config.maxSpawns-s.spawned)).reduce((n,v)=>n+v,upper);
    if(f.heal>=potential('energyAvailable')){
      const refill=f.heal<potential('energyCapacityAvailable');
      for(const source of colonies)rejected[source.room.name]=refill&&source.room.energyAvailable<source.room.energyCapacityAvailable?
        'INSUFFICIENT_ENERGY':'INSUFFICIENT_FIREPOWER';
      s.reason='PROTECT_ASSETS';return;
    }
  }
  for(const entry of deadline===undefined?s.roster:[]){
    if(entry.lost)continue;
    const c=Game.creeps[entry.name];
    if(c&&!c.spawning)continue;
    const spawn=Object.values(Game.spawns).find(p=>p.spawning?.name===entry.name);
    if(!spawn||!c&&!entry.body)continue;
    const profile=c?threat.profile(c):threat.profile(/** @type {Creep} */ ({
      body:(entry.body||[]).map(type=>({type,hits:100})),pos:spawn.pos}));
    if(profile.attack&&!melee)continue;
    const eta=(spawn.spawning?.remainingTime??entry.readyAt-Game.time)+travel(spawn.pos,pos,profile.attack?1:3,memory,user,true);
    if(!Number.isFinite(eta)||profile.attack&&!intercept&&eta>=towerUntil)continue;
    arrivals[entry.name]=eta;
    existing.push({name:entry.name,profile,eta});
  }
  for(const c of actors){
    if(deadline!==undefined&&c.room.name!==name)continue;
    const guard=c.memory.role==='spawnGuard'&&c.memory.targetRoom===name&&c.room.name===name;
    if(!guard&&c.memory.role!=='defender'||c.spawning||busy.has(c.name))continue;
    const home=c.memory.home||'',assigned=c.memory.defenseRoom;
    if(!guard&&(assigned&&assigned!==name&&home!==name&&memory.defense?.rooms[assigned]?.mode!=='clear'||
      home!==name&&memory.defense?.rooms[home]?.lastThreat===Game.time))continue;
    const profile=threat.profile(c);
    const medic=threat.medic(c);
    if(!profile.move||!profile.attack&&!profile.ranged&&!profile.heal)continue;
    if(medic?profile.hits<profile.maxHits*0.8:
      threat.needsRecovery(c,profile,memory.intel[c.room.name]?.hostiles||[]))continue;
    const range=profile.attack&&!profile.ranged?1:3;
    if(profile.ttl<=config.reserveTicks)continue;
    const distance=travel(c.pos,pos,range,memory,user,false,c);
    if((guard||range===1&&!melee)&&distance>0)continue;
    const eta=Math.ceil((distance*Math.max(profile.move,profile.weight*2)+profile.fatigue)/profile.move);
    if(eta>=Math.min(profile.ttl-config.reserveTicks,target.ttl)||range===1&&distance>0&&!intercept&&eta>=towerUntil)continue;
    arrivals[c.name]=eta;
    const cover=medic&&c.room.name===name?colony.structures.find(t=>
      t.structureType===STRUCTURE_RAMPART&&t.my&&c.pos.inRangeTo(t,0))?.hits:undefined;
    existing.push({name:c.name,creep:c,guard,profile,eta,cover,local:c.room.name===name});
  }
  existing.sort((a,b)=>a.eta-b.eta||String(a.name).localeCompare(String(b.name)));
  /** @param {Member[]} team */
  function accept(team){
    s.coordinated=true;
    s.eta=Math.max(...team.map(m=>m.eta));
    s.mode=s.eta<=(s.contactIn??0)?'intercept':'hold';
    s.reason=team.some(m=>m.request)?'REGIONAL_REINFORCEMENT':'COMBINED_COVER';
    const medic=team.find(m=>!threat.armedProfile(m.profile))?.creep;
    s.rally=team.length>1&&team.some(m=>!m.creep||m.eta>config.stagingRange||
      medic&&m.creep!==medic&&(medic.room.name!==m.creep.room.name||!medic.pos.inRangeTo(m.creep,1)));
    for(const member of team){
      if(member.request){
        (s.requests||=[]).push(member.request);
        if(member.request.sponsor)busy.add(member.request.sponsor);
      }else if(member.name){
        s.assigned.push(member.name);busy.add(member.name);
        if(member.creep&&!member.guard)member.creep.memory.defenseRoom=name;
      }
    }
    if(s.requests)s.request=s.requests[0];
  }
  const ready=existing.find(m=>viable([m]));
  if(ready)return accept([ready]);
  if(existing.length>1&&viable(existing))return accept(existing);
  // A distant or weak reserve must not invalidate a viable pair already nearby.
  const pool=existing.slice(0,config.maxSponsors);
  // Evaluate one shared medic at a time. An exposed spare must not prevent
  // an otherwise viable group of fighters from using a safer medic.
  if(existing.length>2){
    const fighters=existing.filter(m=>threat.armedProfile(m.profile));
    if(fighters.length>=2&&fighters.length<existing.length){
      if(viable(fighters))return accept(fighters);
      if(existing.length>fighters.length+1)for(const medic of pool){
        if(threat.armedProfile(medic.profile))continue;
        const group=[...fighters,medic];
        if(viable(group))return accept(group);
      }
    }
  }
  for(let i=0;i<pool.length;i++)for(let j=0;j<i;j++){
    if(viable([pool[i],pool[j]]))return accept([pool[i],pool[j]]);
  }
  if(deadline!==undefined)return;
  s.reason='PROTECT_ASSETS';
  if(s.spawned>=config.maxSpawns||Game.time-s.since>CREEP_LIFE_TIME){s.reason='INCIDENT_BUDGET_EXHAUSTED';return;}
  if(target.ttl<=config.usefulTicks){s.reason='TOO_LATE_TO_REINFORCE';return;}
  const budget=config.maxSpawns*Math.max(...colonies.map(c=>c.room.energyCapacityAvailable))-s.spent;
  const xy=territory.coordinates(name);
  const sources=colonies.flatMap(c=>{
    const home=c.room.name,spawn=c.spawns.find(p=>!p.spawning&&p.isActive?.()!==false);
    const window=availability(c,name,busy,memory);
    if(typeof window==='string'||!spawn){rejected[home]=typeof window==='string'?window:'NO_SPAWN';return [];}
    const choices=force.choices(Math.min(budget,c.room.energyAvailable),incoming,melee);
    const builds=choices.filter(b=>b.body.length*CREEP_SPAWN_TIME<=window);
    if(!builds.length){rejected[home]=choices.length?'REPLACEMENT_WINDOW':'INSUFFICIENT_ENERGY';return [];}
    const p=territory.coordinates(home);
    const lower=Math.max(0,Math.abs((p.x-xy.x)*50+spawn.pos.x-pos.x)-3,Math.abs((p.y-xy.y)*50+spawn.pos.y-pos.y)-3);
    return [{home,spawn,builds,lower}];
  }).sort((a,b)=>a.lower-b.lower||a.home.localeCompare(b.home));
  const slots=config.maxSpawns-s.spawned;
  // Rotate overflow through the bounded shortlist rather than permanently
  // excluding stronger or differently connected rooms.
  if(sources.length>config.maxSponsors){
    const extra=sources.splice(config.maxSponsors-slots);
    const peak=(/** @type {typeof extra[number]} */ r)=>Math.max(...r.builds.map(b=>b.profile.attack+b.profile.ranged));
    extra.sort((a,b)=>peak(b)-peak(a)||a.lower-b.lower);
    const index=Math.floor((Game.time-s.since)/config.routeTicks)%extra.length;
    sources.push(...extra.slice(index),...extra.slice(0,index));
  }
  const ceiling=sources.map(r=>Math.max(...r.builds.map(b=>b.profile.attack+b.profile.ranged)))
    .sort((a,b)=>b-a).slice(0,slots).reduce((n,v)=>n+v,0)+existing.reduce((n,m)=>n+m.profile.attack+m.profile.ranged,0);
  if(!Number.isFinite(require('defense.focus').finish(f,target,0,ceiling))){
    for(const r of sources)rejected[r.home]='INSUFFICIENT_FIREPOWER';
    return;
  }
  /** @type {Member[][]} */
  const groups=[];
  let searched=0;
  for(const {home,spawn,builds,lower} of sources){
    if(searched>=config.maxSponsors){rejected[home]='SEARCH_LIMIT';continue;}
    if(lower+config.usefulTicks>=target.ttl){rejected[home]='TOO_LATE';continue;}
    const earliest=lower+Math.min(...builds.map(b=>b.body.length*CREEP_SPAWN_TIME));
    if(!Number.isFinite(require('defense.focus').finish(f,target,earliest,ceiling))){
      rejected[home]='INSUFFICIENT_FIREPOWER';continue;
    }
    searched++;
    const times=new Map();
    const members=builds.flatMap(({body,profile})=>{
      const range=profile.attack?1:3;
      if(!times.has(range))times.set(range,travel(spawn.pos,pos,range,memory,user,true));
      const eta=times.get(range)+body.length*CREEP_SPAWN_TIME;
      if(eta+config.usefulTicks>=target.ttl||profile.attack&&!intercept&&eta>=towerUntil)return [];
      const request={role:'defender',body,priority:2.5,reason:'ROOM_DEFENSE',targetRoom:name,defenseRoom:name,sponsor:home,eta};
      return [{profile,eta,request}];
    });
    if(members.length)groups.push(members);
    rejected[home]=members.length?'NO_VIABLE_COMBINATION':[...times.values()].some(Number.isFinite)?'TOO_LATE':'NO_ROUTE';
  }
  /** @type {{team:Member[],score:number}} */
  const best={team:[],score:Infinity};
  /** @param {Member[]} recruits */
  function evaluate(recruits){
    const cost=recruits.reduce((n,m)=>n+threat.cost(m.request?.body||[]),0);
    if(cost>budget)return;
    const options=existing.length?[existing, ...pool.map(m=>[m]),[]]:[[]];
    for(const allies of options){
      const team=[...allies,...recruits];
      const score=Math.max(...team.map(m=>m.eta))+cost/config.energyPerTick;
      if(score<best.score&&viable(team)){best.team=team;best.score=score;}
    }
  }
  for(const group of groups)for(const m of group)evaluate([m]);
  if(!best.team.length&&slots>=2){
    for(let i=0;i<groups.length;i++)for(let j=0;j<i;j++)
      for(const a of groups[i])for(const b of groups[j])evaluate([a,b]);
  }
  if(best.team.length){
    for(const home in rejected)if(rejected[home]==='NO_VIABLE_COMBINATION')rejected[home]='ALTERNATE';
    for(const m of best.team)if(m.request?.sponsor)delete rejected[m.request.sponsor];
    return accept(best.team);
  }
  if(sources.length&&sources.every(r=>rejected[r.home]==='TOO_LATE'))s.reason='TOO_LATE_TO_REINFORCE';
}
module.exports={plan};
