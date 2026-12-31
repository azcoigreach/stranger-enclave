'use strict';
const territory=require('territory.policy');
const routes=require('territory.routes');
const intel=require('territory.intel');
const ranking=require('operations.ranking');
const threat=require('defense.threat');
const limits=require('core.config').intervals;
const risk=require('operations.risk');

/** @param {BotMemory} m */
function registry(m){
  const state=m.survey ||= {leases:{},edges:{},campaignAfter:0,loops:0};
  // Legacy shared deadlines have no author. A physical failure may match
  // an unsafe entry by a scout that has since died. Never shorten a shared
  // deadline, even on a perfect match. An overlapping private warning may
  // also have been overwritten by a shorter shared one in the old format.
  if(!state.privateApproaches){
    state.privateApproaches=true;
    for(const scout of Object.values(Game.creeps)){
      if(scout.memory.role!=='scout')continue;
      const blocks=scout.memory.scoutBlockedExits;
      if(!blocks)continue;
      const entry=scout.memory.surveyTrack?.crossings.slice(-1)[0];
      for(const [edge,end] of Object.entries(blocks)){
        if(state.edges[edge]===undefined||end<=Game.time)continue;
        state.edges[edge]=Math.max(state.edges[edge],end);
        // Keep the old approach preference private for one reversal
        // interval. Otherwise simultaneous expiry recreates the lockout
        // by assigning both scouts the same inaccessible exits again.
        if(entry?.to===scout.room.name&&edge.startsWith(entry.to+'/')&&
            edge!==entry.to+'/'+entry.from&&entry.tick<end-1000&&end<=Game.time+500)
          blocks[edge]=end+require('core.config').intervals.scoutReverse;
      }
    }
    cached=undefined;
  }
  return state;
}
/** @param {BotMemory} m */
function clean(m){
  const state=registry(m);
  for(const [room,lease] of Object.entries(state.leases)){
    const owner=Game.creeps[lease.scout];
    if(owner?.memory.role==='scout'&&owner.memory.targetRoom===room)continue;
    if(!owner&&lease.pending&&Game.time-lease.since<=4&&(Game.time===lease.since||Object.values(Game.spawns).some(s=>s.spawning?.name===lease.scout)))continue;
    if(!owner&&lease.kind==='campaign'&&m.campaign?.recon===room&&!Game.rooms[room])dangerRetry(state,room);
    delete state.leases[room];
  }
  risk.expire(m,state);
  if(state.pending)for(const [name,entry] of Object.entries(state.pending))
    if(Game.creeps[name]||Game.time-entry.tick>4)delete state.pending[name];
  for(const [edge,end] of Object.entries(state.edges))if(end<=Game.time)delete state.edges[edge];
  return state;
}
/** @param {Creep} c @param {BotMemory} m */
function release(c,m){
  const target=c.memory.targetRoom;
  if(target&&m.survey?.leases[target]?.scout===c.name)delete m.survey.leases[target];
  delete c.memory.targetRoom;delete c.memory.scoutSince;delete c.memory.surveyOwner;
}
// A single sponsor comparison uses one immutable view of the map. Never retain
// threat decisions, directional exclusions or room status across comparisons.
function graph(){
  /** @type {Map<string,string[]>} */const neighbors=new Map();
  /** @type {Map<string,boolean>} */const open=new Map();
  return {
    /** @param {string} name */
    exits(name){
      let list=neighbors.get(name);
      if(!list)neighbors.set(name,list=Object.values(Game.map.describeExits(name)||{}));
      return list;
    },
    /** @param {string} name @param {BotMemory} m */
    transit(name,m){
      if(!open.has(name))open.set(name,routes.transit(name,m));
      return open.get(name);
    }
  };
}
/** Cardinal graph through the operational area. The exception for a former core permits only a destination.
 * @param {BotMemory} m @param {string[]} origins @param {Record<string,number>} [edges] */
function distances(m,origins,edges,map=graph()){
  const username=intel.username();
  /** @type {Record<string,number>} */const steps={};
  const queue=origins.filter(n=>territory.operational(n,m.block));
  for(const name of queue)steps[name]=0;
  for(let i=0;i<queue.length;i++){
    const from=queue[i];
    for(const next of map.exits(from)){
      if(steps[next]!==undefined||!map.transit(next,m)||(edges?.[from+'/'+next]||0)>Game.time)continue;
      const info=m.intel[next];
      if(!intel.probe(info,username))continue;
      steps[next]=steps[from]+1;
      if(routes.scoutThrough(info,username))queue.push(next);
    }
  }
  return steps;
}
/** @param {string} n @param {BlockBounds} block */
function sector(n,block){
  const {x,y}=territory.coordinates(n);
  return (x>block.minX+4?1:0)+(y>block.minY+4?2:0);
}
/** @param {BotMemory} m */
function objectives(m,map=graph()){
  const homes=Object.keys(m.colonies).filter(n=>territory.contains(n,m.block)&&Game.rooms[n]?.controller?.my);
  const adjacent=new Set(homes.flatMap(map.exits));
  const priority=new Set(),interrupted=new Set(),productive=new Set(),strategic=new Set(m.claimRanking?.resurvey||[]);
  for(const c of Object.values(m.colonies)){
    for(const n of c.expansion?.resurvey||[])priority.add(n);
    for(const op of ranking.operations(c)){
      if(op.retiring)continue;
      if(op.reason==='STALE_INTEL'){priority.add(op.room);interrupted.add(op.room);}
      if(op.delivered>0&&['ACTIVE','STALE_INTEL'].includes(op.reason))productive.add(op.room);
    }
  }
  if(m.passage?.goal?.kind==='access')priority.add(m.passage.goal.room);
  return {homes,adjacent,priority,interrupted,productive,strategic,block:m.block};
}
/** @param {string} n @param {number} hops @param {ReturnType<typeof objectives>} o */
function horizon(n,hops,o){
  if(territory.highway(n,o.block))return limits.perimeterSurvey;
  if(o.interrupted.has(n))return 500;
  return o.adjacent.has(n)?250:o.productive.has(n)?500:hops>=5?3000:1500;
}
/** Routine scouting yields to the same tower and essential-building priorities as remote staffing.
 * @param {Room} room @param {ColonyRecord|undefined} record @param {AnyStructure[]} structures */
function infrastructureBusy(room,record,structures){
  if(structures.some(s=>s.structureType===STRUCTURE_TOWER&&s.my&&s.store.getFreeCapacity(RESOURCE_ENERGY)>0))return true;
  const level=room.controller?.level||0;
  return !!record?.layout?.buildings.some(b=>(b.type===STRUCTURE_SPAWN||b.type===STRUCTURE_TOWER)&&
    !structures.some(s=>s.structureType===b.type&&s.pos.x===b.x&&s.pos.y===b.y)&&
    structures.filter(s=>s.structureType===b.type&&(!('my' in s)||s.my)).length<(CONTROLLER_STRUCTURES[b.type][level]||0));
}
/** @param {Room} room @param {BotMemory} m */
function sponsorReady(room,m){
  if(!room.controller?.my||room.controller.level<2||room.controller.ticksToDowngrade<5000||room.energyAvailable<50)return false;
  const suppressed=m.colonies[room.name]?.scoutSuppressedSince;
  if(suppressed!==undefined&&Game.time-suppressed>=50)return false;
  const colony=require('colony.snapshot').create(room),demand=require('economy.demand');
  const {viable,pending}=demand.localWorkforce(colony);
  return demand.specialized(colony)&&viable+pending>=2&&!colony.hostiles.some(threat.armed)&&
    !infrastructureBusy(room,m.colonies[room.name],colony.structures);
}
/** @param {RegionalSurvey} state @param {string} room */
function dangerRetry(state,room){
  const prior=state.campaignDanger;
  const strikes=prior?.room===room&&Game.time-prior.tick<=2000?Math.min(4,prior.strikes+1):1;
  state.campaignDanger={room,tick:Game.time,strikes};
  const duration=125*2**(strikes-1);
  state.campaignAfter=Game.time+duration;
  return duration;
}
/** @param {RoomPosition} origin @param {BotMemory} m @param {string} home @param {string} target
 * @param {Record<string,number>} [privateBlocks] */
function reconPath(origin,m,home,target,privateBlocks){
  if(m.intel[target]?.npc||risk.towerClosed(m.intel[target],true))return null;
  const blocked=(/** @type {string} */ edge)=>
    (m.survey?.edges[edge]||0)>Game.time||(privateBlocks?.[edge]||0)>Game.time;
  // A border tile can also be an entrance. Mask outbound edges here,
  // then only the forbidden directions actually traversed farther away.
  const avoid=new Set(),goal=new RoomPosition(25,25,target);
  const allowed=(/** @type {string} */ from,/** @type {string} */ to)=>
    from===origin.roomName?!blocked(from+'/'+to):!avoid.has(from+'/'+to);
  for(let attempt=0;attempt<2;attempt++){
    const result=require('operations.corridor').search(origin,goal,20,m,home,target,true,true,undefined,allowed,true);
    if(!result?.path.length)return null;
    let from=origin.roomName,valid=true;
    for(const step of result.path){
      if(risk.exposed(m.intel[step.roomName],step))return null;
      if(step.roomName===from)continue;
      const edge=from+'/'+step.roomName;
      if(blocked(edge)){
        if(attempt||from===origin.roomName)return null;
        avoid.add(edge);valid=false;
      }
      from=step.roomName;
    }
    if(valid)return result;
  }
  return null;
}
/** The civilian exclusion remains authoritative for every transit room. Only a named
 * campaign destination can be probed sooner, after a separate threat backoff.
 * @param {BotMemory} m */
function campaignDue(m){
  const c=m.campaign,n=c?.recon;
  if(!c||!n||require('operations.observer').pending(m,n)||c.phase==='recovery'||Game.rooms[n]||!territory.contains(n,m.block))return false;
  const i=m.intel[n],s=m.survey;
  if(!i||i.npc||risk.towerClosed(i,true)||Game.time-i.lastSeen<=3||(s?.campaignAfter||0)>Game.time)return false;
  return !((i.unsafeUntil||0)>Game.time&&Game.time-i.lastSeen<125);
}
/** @param {BotMemory} m */
function plan(m){
  const map=graph(),objective=objectives(m,map),edges=m.survey?.edges,reach=distances(m,objective.homes,edges,map);
  const homes=[...new Set(Object.values(Game.spawns).filter(s=>s.my).map(s=>s.room.name))]
    .filter(n=>territory.contains(n,m.block)&&sponsorReady(Game.rooms[n],m)).sort();
  const paths=homes.map(home=>distances(m,[home],edges,map));
  const work=Object.keys(reach).filter(n=>n!==m.campaign?.recon&&territory.operational(n,m.block)&&!objective.homes.includes(n)&&paths.some(path=>path[n]!==undefined));
  // Each serviceable component competes for one slot before a large region takes a second.
  // At saturation, missed visits accrue until the next replacement can move to the oldest component.
  const components=homes.map((home,i)=>({home,i,names:work.filter(n=>paths[i][n]!==undefined)}))
    .filter((group,i)=>group.names.length&&!homes.slice(0,i).some((home,j)=>paths[i][home]!==undefined&&paths[j][group.home]!==undefined));
  const age=(/** @type {string} */ n)=>Game.time-(m.intel[n]?.lastSeen??-1000000);
  components.sort((a,b)=>Math.max(...b.names.map(age))-Math.max(...a.names.map(age))||a.home.localeCompare(b.home));
  const load=work.reduce((a,n)=>a+Math.min(1,125/horizon(n,reach[n],objective)),0);
  const demand=Math.min(4,Math.max(components.length,Math.ceil(load)));
  /** @type {{home:string;sector:number;campaign?:boolean}[]} */const slots=[];
  const zones=components.flatMap(group=>[0,1,2,3].map(id=>({group,id,names:group.names.filter(n=>sector(n,m.block)===id),count:0})).filter(z=>z.names.length));
  for(let i=0;i<demand&&zones.length;i++){
    const component=components[i];
    const pool=component?zones.filter(z=>z.group===component):zones;
    pool.sort((a,b)=>a.count-b.count||b.names.length-a.names.length||a.id-b.id);
    const zone=pool[0];zone.count++;
    const candidates=homes.map((home,j)=>{
      const steps=zone.names.map(n=>paths[j][n]).filter(Number.isFinite);
      const assigned=slots.filter(s=>s.home===home).length;
      return {home,cost:steps.length?steps.reduce((a,b)=>a+b,0)/steps.length+assigned*4+(zone.names.length-steps.length)*10:Infinity};
    }).sort((a,b)=>a.cost-b.cost||a.home.localeCompare(b.home));
    slots.push({home:candidates[0].home,sector:zone.id});
  }
  if(slots.length===1&&m.home&&homes.includes(m.home)&&work.every(n=>paths[homes.indexOf(m.home||'')][n]!==undefined))slots[0].home=m.home;
  const c=m.campaign;
  if(c?.recon&&homes.includes(c.home)&&campaignDue(m)){
    const spawn=Object.values(Game.spawns).find(s=>s.my&&s.room.name===c.home);
    if(spawn&&reconPath(spawn.pos,m,c.home,c.recon))
      slots.push({home:c.home,sector:sector(c.recon,m.block),campaign:true});
  }
  const serviceHomes=homes.filter((n,i)=>work.some(room=>paths[i][room]!==undefined)||slots.some(slot=>slot.home===n&&slot.campaign));
  /** @type {Map<string,string|undefined>} */ const returnHomes=new Map();
  return {reach,objective,slots,homes,serviceHomes,work,paths,returnHomes};
}
/** Cache only the scheduling calculation. Leases and accepted spawns stay authoritative each tick.
 * @type {{tick:number;key:string;value:ReturnType<typeof plan>}|undefined} */
let cached;
/** @param {BotMemory} m */
function schedule(m){
  const key=[m.block.minX,m.block.minY,m.home].join('/')+'/'+(m.campaign?.recon||'')+'/'+Object.keys(m.colonies).length;
  if(!cached||cached.key!==key||Game.time<cached.tick||Game.time-cached.tick>=require('core.config').intervals.survey)
    cached={key,tick:Game.time,value:plan(m)};
  return cached.value;
}
/** Include accepted intents before the engine exposes either a spawning creep or the spawn state.
 * @param {BotMemory} m @param {string} name @param {string} home @param {string|undefined} target */
function accepted(m,name,home,target){
  const state=registry(m);
  (state.pending||={})[name]={home,tick:Game.time};
  if(target)state.leases[target]={scout:name,since:Game.time,kind:'priority',pending:true};
}
/** @param {Creep} c @param {BotMemory} m @param {ReturnType<typeof plan>} allocation */
function servingHome(c,m,allocation){
  const here=c.room.name,home=c.memory.home||'';
  // Directed private or shared failures can make the return route different from the outbound route.
  const blocks=routes.scoutBlocks(m,c.memory);
  const active=Object.keys(blocks||{}).filter(edge=>(blocks?.[edge]||0)>Game.time);
  const key=here+'|'+home+'|'+active.sort().join(',');
  let sponsor=allocation.returnHomes.get(key);
  if(!allocation.returnHomes.has(key)){
    const symmetric=!active.length;
    const canServe=(/** @type {string} */ n)=>n===here||symmetric&&allocation.paths[allocation.homes.indexOf(n)]?.[here]!==undefined;
    sponsor=allocation.serviceHomes.find(n=>n===home&&canServe(n))||allocation.serviceHomes.find(canServe);
    if(!sponsor&&allocation.serviceHomes.length){
      const paths=distances(m,[here],blocks);
      sponsor=allocation.serviceHomes.filter(n=>paths[n]!==undefined).sort((a,b)=>paths[a]-paths[b])[0];
    }
    allocation.returnHomes.set(key,sponsor);
  }
  return sponsor;
}
/** @param {BotMemory} m */
function roster(m){
  const plan=schedule(m);
  /** @type {Map<string,string>} */const homes=new Map();
  for(const c of Object.values(Game.creeps)){
    if(c.memory.role!=='scout'||(!c.spawning&&(c.ticksToLive??CREEP_LIFE_TIME)<=75))continue;
    const home=c.memory.home||'',sponsor=servingHome(c,m,plan);
    if(sponsor||c.spawning){
      delete c.memory.surveyStrandedSince;
      homes.set(c.name,sponsor||home);
    }else{
      c.memory.surveyStrandedSince??=Game.time;
      if(Game.time-c.memory.surveyStrandedSince<50)homes.set(c.name,home);
    }
  }
  for(const [name,p] of Object.entries(m.survey?.pending||{}))
    if(Game.time-p.tick<=4)homes.set(name,p.home);
  for(const s of Object.values(Game.spawns))if(s.spawning&&Memory.creeps?.[s.spawning.name]?.role==='scout')
    homes.set(s.spawning.name,s.room.name);
  return homes;
}
/** Count accepted and spawning names once, including the bounded overlap with stranded scouts.
 * @param {Map<string,string>} homes @param {number} limit */
function capacity(homes,limit){
  if(homes.size>=limit)return false;
  const live=new Set(homes.keys());
  for(const c of Object.values(Game.creeps))if(c.memory.role==='scout'&&(c.ticksToLive??CREEP_LIFE_TIME)>75)live.add(c.name);
  return live.size<limit+2;
}
/** @param {string} home @param {BotMemory} m */
function wants(home,m){
  if(m.survey)clean(m);
  const slots=schedule(m).slots,routine=slots.filter(slot=>!slot.campaign);
  const local=routine.filter(slot=>slot.home===home).length;
  const campaign=m.campaign,lease=campaign?.recon?m.survey?.leases[campaign.recon]:undefined;
  const due=campaignDue(m);
  const plannedProbe=due&&(!lease||lease.kind==='campaign')&&slots.some(slot=>slot.campaign&&slot.home===campaign?.home);
  if(!local&&!(plannedProbe&&campaign?.home===home))return false;

  const homes=roster(m);
  // Attribute the named probe to its campaign even if its current return route leads to another sponsor.
  // A probe already on its way can still serve after the route from the spawn closes.
  const occupied=due&&lease?.kind==='campaign'&&homes.has(lease.scout);
  if(occupied&&campaign)homes.set(lease.scout,campaign.home);
  const campaignSlots=plannedProbe||occupied?1:0;
  const desired=local+(home===campaign?.home?campaignSlots:0);
  return capacity(homes,routine.length+campaignSlots)&&[...homes.values()].filter(n=>n===home).length<desired;
}
/** @param {string} room @param {BotMemory} m */
function reopened(room,m){
  const touches=(/** @type {string} */ edge)=>edge.split('/').includes(room);
  // Classify old copies before deleting private evidence. A wall opening
  // cannot establish that an entry warning is safe to remove.
  if(m.survey)registry(m);
  for(const c of Object.values(Game.creeps)){
    if(c.memory.scoutBlocked)delete c.memory.scoutBlocked[room];
    const blocks=c.memory.scoutBlockedExits;
    const failures=c.memory.scoutApproaches;
    if(failures)for(const edge of Object.keys(failures))if(touches(edge))delete failures[edge];
    if(blocks)for(const edge of Object.keys(blocks))if(touches(edge))delete blocks[edge];
    if(c.memory.surveyRetries)c.memory.surveyRetries=c.memory.surveyRetries.filter(r=>r.from!==room&&r.to!==room);
    const track=c.memory.surveyTrack;
    if(track?.returnedFrom&&(track.returnedFrom===room||track.room===room))delete track.returnedFrom;
    if(track&&(track.next===room||track.goal===room||track.room===room)){
      delete track.recovery;
      track.best=100;track.advanced=track.moved=Game.time;track.reversals=0;delete track.previousTile;
    }
  }
  cached=undefined;
}
/** @param {Creep} c @param {BotMemory} m @param {string} from @param {string} to @param {string} reason @param {number} [duration] */
function blockEdge(c,m,from,to,reason,duration=500){
  if(!territory.operational(from,m.block)||!territory.operational(to,m.block)||from===to)return;
  const edge=from+'/'+to,until=Game.time+duration;
  const state=registry(m);
  if(reason==='UNSAFE_ENTRY'){
    state.edges[edge]=Math.max(state.edges[edge]||0,until);
    cached=undefined;
  }else{
    const blocks=c.memory.scoutBlockedExits||={};
    const previous=blocks[edge]||0,known=c.memory.scoutApproaches?.[edge];
    blocks[edge]=Math.max(previous,until);
    // A mixed or untagged deadline may include a loop or blocked entry.
    if(reason==='BLOCKED_APPROACH'&&c.room.name===from&&
        (previous<=Game.time||known?.until===previous)){
      (c.memory.scoutApproaches||={})[edge]={tick:Game.time,until:blocks[edge]};
    }else delete c.memory.scoutApproaches?.[edge];
  }
  if(c.memory.surveyTrack)c.memory.surveyTrack.reason=reason;
  release(c,m);
}
/** @param {RoomPosition} pos @param {NonNullable<CreepMemory['surveyTrack']>} track @param {string|undefined} arrivedFrom */
function reversingExit(pos,track,arrivedFrom){
  const {x,y,roomName}=pos,exits=Game.map.describeExits(roomName);
  const horizontal=x<=1?7:x>=48?3:undefined,vertical=y<=1?1:y>=48?5:undefined;
  if(horizontal&&(!vertical||y===track.y))return exits?.[horizontal];
  if(vertical&&(!horizontal||x===track.x))return exits?.[vertical];
  if(!horizontal||!vertical)return;
  // Both coordinates reversed at a corner. Use a recorded approach only if it touches this corner.
  const neighbors=[exits?.[horizontal],exits?.[vertical]];
  if(track.outbound&&neighbors.includes(track.outbound))return track.outbound;
  if(arrivedFrom&&neighbors.includes(arrivedFrom))return arrivedFrom;
}
// Only a recent attempt on this exact hop can defer the short stall timer.
/** @param {Creep} c @param {string} next */
function delayed(c,next){
  const cm=c.memory;
  return cm.lastMove===ERR_BUSY && cm.moveGoal?.tick===Game.time-1 && cm.moveGoal.roomName===next &&
    (cm.moveReason==='WAIT_TRAFFIC'||cm.moveReason==='WAIT_DANGER'||cm.moveReason==='SEARCH_LIMIT');
}
/** Record resolved movement. A normal through-route, a single return and fatigue do not constitute a loop.
 * @param {Creep} c @param {BotMemory} m */
function progress(c,m){
  const {x,y,roomName:room}=c.pos,now=Game.time;
  const t=c.memory.surveyTrack||={room,x,y,moved:now,crossings:[],best:100,advanced:now};
  if(t.room!==room){
    if(t.recovery?.action==='BACKTRACK'&&t.recovery.to===room){
      // A timer limits scheduled reversals. The idle hop remains spent
      // across resets until a new mission or a change in access.
      t.returnedFrom=t.room;
      const blocks=c.memory.scoutBlockedExits||={},edge=room+'/'+t.room;
      delete c.memory.scoutApproaches?.[edge];
      blocks[edge]=Math.max(blocks[edge]||0,now+require('core.config').intervals.scoutReverse);
    }else delete t.returnedFrom;
    delete t.recovery;delete t.pendingReturn;
    delete t.outbound;
    t.crossings=t.crossings.filter(s=>now-s.tick<=16).slice(-2);
    t.crossings.push({from:t.room,to:room,tick:now});
    const [a,b,d]=t.crossings;
    if(d&&c.memory.task!=='SCOUT_RETREAT'&&a.from===b.to&&a.to===b.from&&d.to===a.to){
      blockEdge(c,m,d.from,d.to,'ROOM_LOOP');registry(m).loops++;
      t.crossings=[];
    }
    t.moved=now;t.advanced=now;t.best=100;
  }
  // SCOUT_ENTER temporarily overwrites moveGoal at the border. Keep the last actual outbound step.
  const intended=c.memory.moveGoal;
  if(t.room===room&&intended&&intended.roomName!==room&&c.memory.targetRoom)t.outbound=intended.roomName;
  const tile=y*50+x;
  if(t.room===room&&(t.x!==x||t.y!==y)){
    t.reversals=tile===t.previousTile?(t.reversals||0)+1:0;
    t.previousTile=t.y*50+t.x;
    if(t.reversals>=3&&c.memory.task!=='SCOUT_RETREAT'){
      const arrival=t.crossings[t.crossings.length-1];
      const arrivedFrom=arrival?.to===room&&now-arrival.tick<=16?arrival.from:undefined;
      const neighbor=reversingExit(c.pos,t,arrivedFrom);
      if(neighbor){
        const incoming=arrivedFrom===neighbor&&t.outbound!==neighbor;
        if(incoming)blockEdge(c,m,neighbor,room,'EXIT_TILE_LOOP');
        else blockEdge(c,m,room,neighbor,'EXIT_TILE_LOOP');
        registry(m).loops++;t.reversals=0;
      }
    }
  }else if(t.room!==room){delete t.previousTile;t.reversals=0;}
  if(t.x!==x||t.y!==y||c.fatigue)t.moved=now;
  if(c.memory.targetRoom!==t.goal){t.goal=c.memory.targetRoom;t.advanced=now;t.moved=now;t.best=100;}
  const next=c.memory.moveGoal?.roomName;
  if(next!==t.next){t.next=next;t.best=100;t.advanced=now;}
  if(next&&next!==room&&t.goal){
    const side=Object.entries(Game.map.describeExits(room)||{}).find(([,n])=>n===next)?.[0];
    const range=side==='1'?y:side==='3'?49-x:side==='5'?49-y:side==='7'?x:100;
    if(range<t.best||c.fatigue){t.best=range;t.advanced=now;}
    const limits=require('core.config').intervals,waiting=delayed(c,next);
    if(now-t.moved>=(waiting?limits.scoutProgress:limits.scoutStall)||now-t.advanced>=limits.scoutProgress)
      blockEdge(c,m,room,next,waiting?'BUSY_APPROACH':'NO_APPROACH_PROGRESS',waiting?limits.scoutStall:undefined);
  }
  t.x=x;t.y=y;t.room=room;
}
/** @param {Creep} c @param {BotMemory} m @param {string} n @param {SurveyLease['kind']} kind */
function claim(c,m,n,kind){
  if(require('operations.observer').pending(m,n))return false;
  if(!routes.destination(n,m)&&!(kind==='routine'&&c.memory.role==='scout'&&
    territory.highway(n,m.block)&&routes.transit(n,m)))return false;
  const state=registry(m),held=state.leases[n];
  if(held&&held.scout!==c.name&&(held.pending||Game.creeps[held.scout]?.memory.targetRoom===n))return false;
  c.memory.targetRoom=n;c.memory.scoutSince=Game.time;c.memory.surveyOwner=c.id;
  state.leases[n]={scout:c.name,since:Game.time,kind};
  c.memory.surveyBurst=kind==='routine'?0:Math.min(2,(c.memory.surveyBurst||0)+1);
  return true;
}
/** @param {Creep} c @param {string} to @param {number} delay */
function retry(c,to,delay){
  c.memory.surveyRetries=[...(c.memory.surveyRetries||[]).slice(-11),{from:c.room.name,to,until:Game.time+delay}];
}
/** @param {Creep} c @param {BotMemory} m */
function choose(c,m){
  const state=clean(m),plan=schedule(m),{reach,objective,slots}=plan,here=c.room.name;
  const home=servingHome(c,m,plan)||c.memory.home||here;
  if(home!==c.memory.home)c.memory.home=home;
  const paths=distances(m,[here],routes.scoutBlocks(m,c.memory));
  const homeslots=slots.filter(s=>s.home===home);
  const peers=Object.values(Game.creeps).filter(p=>p.memory.role==='scout'&&p.memory.home===home).map(p=>p.name).sort();
  const zone=homeslots.length?homeslots[Math.max(0,peers.indexOf(c.name))%homeslots.length].sector:sector(home||here,m.block);
  const ordinaryTurn=(c.memory.surveyBurst||0)>=2;
  if(c.memory.surveyRetries)c.memory.surveyRetries=c.memory.surveyRetries.filter(entry=>entry.until>Game.time);
  // Keep at least one scout available for blind spots on the ring, but avoid
  // diverting the entire team there while the interior is still unknown.
  const ringBusy=Object.keys(state.leases).some(n=>territory.highway(n,m.block));
  const candidates=Object.keys(paths).filter(n=>n!==here&&n!==m.campaign?.recon&&routes.transit(n,m)&&!require('operations.observer').pending(m,n)&&!objective.homes.includes(n)&&!state.leases[n]&&
    (c.memory.scoutBlocked?.[n]||0)<=Game.time&&!c.memory.surveyRetries?.some(e=>e.from===here&&e.to===n)).map(n=>{
    const age=m.intel[n]?Game.time-m.intel[n].lastSeen:Infinity;
    const interval=horizon(n,reach[n]??paths[n],objective);
    const priority=territory.contains(n,m.block)&&(objective.priority.has(n)||objective.productive.has(n));
    // Unseen rooms precede periodic refresh in their class. Overdue work eventually outranks locality.
    const local=sector(n,m.block)===zone;
    // Reserve travel time before a refresh deadline without immediately reversing a recent entrance.
    const lastCrossing=c.memory.surveyTrack?.crossings.slice(-1)[0];
    const cooldown=slots.length<=1||lastCrossing?.from===n?250:90;
    const due=Math.max(cooldown,Math.min(priority?500:interval,interval*0.75)-paths[n]*limits.scoutHop);
    // Use ticks overdue on a common scale so frequent adjacent deadlines cannot bury distant rooms.
    const nearbyBonus=paths[n]<=3&&(interval===250||objective.interrupted.has(n))?520:0;
    const score=Number.isFinite(age)
      ? age-due-paths[n]*limits.scoutHop+nearbyBonus-(local?0:75)+(objective.strategic.has(n)?20:0)
      : 1000000-paths[n]*40-(local?0:375)-(ringBusy&&territory.highway(n,m.block)?1000:0);
    // Bound the number of consecutive discoveries before overdue refresh.
    const rotate=!priority&&(c.memory.frontierBurst||0)>=limits.frontierBurst&&Number.isFinite(age)&&age>=interval;
    return {n,priority,age,score,due,rotate};
  }).filter(v=>v.age>v.due);
  const general=candidates.some(v=>!v.priority);
  const recon=m.campaign?.recon;
  if(recon&&m.campaign?.home===home&&m.campaign?.phase!=='recovery'&&(!ordinaryTurn||!candidates.length)&&
    !state.leases[recon]&&!c.memory.surveyRetries?.some(e=>e.from===here&&e.to===recon)&&campaignDue(m)){
    const path=reconPath(c.pos,m,home,recon,c.memory.scoutBlockedExits);
    if(path?.path.length&&claim(c,m,recon,'campaign'))return {paths,probe:path};
    // Another scout may still have a viable approach.
    if(Object.keys(c.memory.scoutBlockedExits||{}).length)retry(c,recon,50);
    else state.campaignAfter=Game.time+50;
  }
  candidates.sort((a,b)=>(ordinaryTurn?1:-1)*(Number(a.priority)-Number(b.priority))||Number(objective.interrupted.has(b.n))-Number(objective.interrupted.has(a.n))||Number(b.rotate)-Number(a.rotate)||b.score-a.score||a.n.localeCompare(b.n));
  const best=candidates[0];
  if(best&&claim(c,m,best.n,best.priority?'priority':'routine')){
    if(!best.priority)c.memory.frontierBurst=Number.isFinite(best.age)?0:
      Math.min(limits.frontierBurst,(c.memory.frontierBurst||0)+1);
    if(ordinaryTurn&&!general)c.memory.surveyBurst=0;
  }
  return {paths,probe:undefined};
}
module.exports={capacity,dangerRetry,reconPath,campaignDue,reopened,accepted,roster,infrastructureBusy,registry,clean,distances,objectives,horizon,sector,plan,schedule,wants,release,claim,progress,delayed,blockEdge,retry,choose};
