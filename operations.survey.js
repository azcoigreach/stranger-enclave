'use strict';
const territory=require('territory.policy');
const intel=require('territory.intel');
const ranking=require('operations.ranking');
const threat=require('defense.threat');

/** @param {BotMemory} m */
function registry(m){
  return m.survey ||= {leases:{},edges:{},campaignAfter:0,loops:0};
}
/** @param {BotMemory} m */
function clean(m){
  const state=registry(m);
  for(const [room,lease] of Object.entries(state.leases)){
    const owner=Game.creeps[lease.scout];
    if(owner?.memory.role==='scout'&&owner.memory.targetRoom===room)continue;
    if(!owner&&lease.pending&&Game.time-lease.since<=4&&(Game.time===lease.since||Object.values(Game.spawns).some(s=>s.spawning?.name===lease.scout)))continue;
    delete state.leases[room];
  }
  if(state.pending)for(const [name,entry] of Object.entries(state.pending))
    if(Game.creeps[name]||Game.time-entry.tick>4)delete state.pending[name];
  for(const [edge,end] of Object.entries(state.edges))if(end<=Game.time)delete state.edges[edge];
  return state;
}
/** @param {Creep} c @param {BotMemory} m */
function release(c,m){
  const target=c.memory.targetRoom;
  if(target&&m.survey?.leases[target]?.scout===c.name)delete m.survey.leases[target];
  delete c.memory.targetRoom;delete c.memory.scoutSince;
}
/** Cardinal graph for the saved block. The exception for a former core permits only a destination.
 * @param {BotMemory} m @param {string[]} origins @param {Record<string,number>} [edges] */
function distances(m,origins,edges){
  const username=m.intel[m.home||'']?.owner||'';
  /** @type {Record<string,number>} */const steps={};
  const queue=[...origins];
  for(const name of queue)steps[name]=0;
  for(let i=0;i<queue.length;i++){
    const from=queue[i];
    for(const next of Object.values(Game.map.describeExits(from)||{})){
      if(steps[next]!==undefined||!territory.contains(next,m.block)||(edges?.[from+'/'+next]||0)>Game.time)continue;
      if(Game.map.getRoomStatus?.(next)?.status==='closed')continue;
      const info=m.intel[next];
      if(!intel.scoutDestination(info,username))continue;
      steps[next]=steps[from]+1;
      if(!info||intel.safe(info,username,false))queue.push(next);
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
function objectives(m){
  const homes=Object.keys(m.colonies).filter(n=>Game.rooms[n]?.controller?.my);
  if(!homes.length&&m.home)homes.push(m.home);
  const adjacent=new Set(homes.flatMap(n=>Object.values(Game.map.describeExits(n)||{})));
  const priority=new Set(),interrupted=new Set(),strategic=new Set(m.claimRanking?.resurvey||[]);
  for(const c of Object.values(m.colonies)){
    for(const n of c.expansion?.resurvey||[])priority.add(n);
    for(const op of ranking.operations(c))if(!op.retiring&&op.reason==='STALE_INTEL'){priority.add(op.room);interrupted.add(op.room);}
  }
  if(m.passage?.goal?.kind==='access')priority.add(m.passage.goal.room);
  return {homes,adjacent,priority,interrupted,strategic};
}
/** @param {string} n @param {number} hops @param {ReturnType<typeof objectives>} o */
function horizon(n,hops,o){
  if(o.interrupted.has(n))return 500;
  return o.adjacent.has(n)?250:hops>=5?3000:1500;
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
/** @param {BotMemory} m */
function plan(m){
  const objective=objectives(m),reach=distances(m,objective.homes,m.survey?.edges);
  const work=Object.keys(reach).filter(n=>!objective.homes.includes(n));
  const load=work.reduce((a,n)=>a+Math.min(1,125/horizon(n,reach[n],objective)),0);
  const demand=Math.min(4,Math.ceil(load));
  const spawns=Object.values(Game.spawns).filter(s=>s.my&&s.room.controller?.my&&s.room.controller.level>=2&&
    s.room.controller.ticksToDowngrade>=5000&&s.room.energyAvailable>=50&&!s.room.find(FIND_HOSTILE_CREEPS).some(threat.armed)&&
    !infrastructureBusy(s.room,m.colonies[s.room.name],s.room.find(FIND_STRUCTURES)));
  const homes=[...new Set(spawns.map(s=>s.room.name))].sort();
  const paths=homes.map(home=>distances(m,[home],m.survey?.edges));
  /** @type {{home:string;sector:number}[]} */const slots=[];
  const zones=[0,1,2,3].map(id=>({id,names:work.filter(n=>sector(n,m.block)===id)})).filter(z=>z.names.length).sort((a,b)=>b.names.length-a.names.length||a.id-b.id);
  for(let i=0;i<demand&&homes.length;i++){
    const zone=zones[i%zones.length];
    const candidates=homes.map((home,j)=>{
      const distances=zone.names.map(n=>paths[j][n]).filter(Number.isFinite);
      const assigned=slots.filter(s=>s.home===home).length;
      return {home,cost:distances.length?distances.reduce((a,b)=>a+b,0)/distances.length+assigned*4+(zone.names.length-distances.length)*10:Infinity};
    }).sort((a,b)=>a.cost-b.cost||a.home.localeCompare(b.home));
    if(Number.isFinite(candidates[0].cost))slots.push({home:candidates[0].home,sector:zone.id});
  }
  // A single small frontier retains the original sponsor while it can actually reach the work.
  if(slots.length===1&&m.home&&homes.includes(m.home)&&work.every(n=>paths[homes.indexOf(m.home||'')][n]!==undefined))slots[0].home=m.home;
  const campaign=m.campaign;
  if(campaign?.recon&&campaign.phase!=='recovery'&&homes.includes(campaign.home)&&slots.length)
    slots.push({home:campaign.home,sector:sector(campaign.recon,m.block)});
  return {reach,objective,slots};
}
/** Cache only the scheduling calculation. Leases and accepted spawns stay authoritative each tick.
 * @type {{tick:number;key:string;value:ReturnType<typeof plan>}|undefined} */
let cached;
/** @param {BotMemory} m */
function schedule(m){
  const key=String(m.home)+'/'+(m.campaign?.recon||'')+'/'+Object.keys(m.colonies).length;
  if(!cached||cached.key!==key||Game.time<cached.tick||Game.time-cached.tick>=25)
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
/** @param {BotMemory} m */
function roster(m){
  /** @type {Map<string,string>} */const homes=new Map();
  for(const c of Object.values(Game.creeps))if(c.memory.role==='scout'&&(c.spawning||(c.ticksToLive??CREEP_LIFE_TIME)>75))
    homes.set(c.name,c.memory.home||'');
  for(const [name,p] of Object.entries(m.survey?.pending||{}))
    if(Game.time-p.tick<=4)homes.set(name,p.home);
  for(const s of Object.values(Game.spawns))if(s.spawning&&Memory.creeps?.[s.spawning.name]?.role==='scout')
    homes.set(s.spawning.name,s.room.name);
  return homes;
}
/** @param {string} home @param {BotMemory} m */
function wants(home,m){
  const slots=schedule(m).slots,homes=roster(m);
  return homes.size<slots.length&&[...homes.values()].filter(n=>n===home).length<slots.filter(s=>s.home===home).length;
}
/** @param {Creep} c @param {BotMemory} m @param {string} from @param {string} to @param {string} reason */
function blockEdge(c,m,from,to,reason){
  if(!territory.contains(from,m.block)||!territory.contains(to,m.block)||from===to)return;
  const edge=from+'/'+to,until=Game.time+500;
  (c.memory.scoutBlockedExits||={})[edge]=until;
  registry(m).edges[edge]=until;
  if(c.memory.surveyTrack)c.memory.surveyTrack.reason=reason;
  release(c,m);
}
/** Record resolved movement. A normal through-route, a single return and fatigue do not constitute a loop.
 * @param {Creep} c @param {BotMemory} m */
function progress(c,m){
  const {x,y,roomName:room}=c.pos,now=Game.time;
  const t=c.memory.surveyTrack||={room,x,y,moved:now,crossings:[],best:100,advanced:now};
  if(t.room!==room){
    t.crossings=t.crossings.filter(s=>now-s.tick<=16).slice(-2);
    t.crossings.push({from:t.room,to:room,tick:now});
    const [a,b,d]=t.crossings;
    if(d&&c.memory.task!=='SCOUT_RETREAT'&&a.from===b.to&&a.to===b.from&&d.to===a.to){
      blockEdge(c,m,d.from,d.to,'ROOM_LOOP');registry(m).loops++;
      t.crossings=[];
    }
    t.moved=now;t.advanced=now;t.best=100;
  }
  const tile=y*50+x;
  if(t.room===room&&(t.x!==x||t.y!==y)){
    t.reversals=tile===t.previousTile?(t.reversals||0)+1:0;
    t.previousTile=t.y*50+t.x;
    if(t.reversals>=3&&c.memory.task!=='SCOUT_RETREAT'){
      const side=x<=1?7:x>=48?3:y<=1?1:y>=48?5:undefined;
      const neighbor=side&&Game.map.describeExits(room)?.[side];
      if(neighbor){
        if(c.memory.task==='SCOUT_ENTER')blockEdge(c,m,neighbor,room,'EXIT_TILE_LOOP');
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
    if(now-t.moved>=12||now-t.advanced>=65)blockEdge(c,m,room,next,'NO_APPROACH_PROGRESS');
  }
  t.x=x;t.y=y;t.room=room;
}
/** @param {Creep} c @param {BotMemory} m @param {string} n @param {SurveyLease['kind']} kind */
function claim(c,m,n,kind){
  const state=registry(m),held=state.leases[n];
  if(held&&held.scout!==c.name&&Game.creeps[held.scout]?.memory.targetRoom===n)return false;
  c.memory.targetRoom=n;c.memory.scoutSince=Game.time;
  state.leases[n]={scout:c.name,since:Game.time,kind};
  c.memory.surveyBurst=kind==='routine'?0:Math.min(2,(c.memory.surveyBurst||0)+1);
  return true;
}
/** @param {Creep} c @param {BotMemory} m */
function choose(c,m){
  const state=clean(m),{reach,objective,slots}=schedule(m),here=c.room.name,home=c.memory.home||'';
  const paths=distances(m,[here],{...state.edges,...c.memory.scoutBlockedExits});
  const homeslots=slots.filter(s=>s.home===home);
  const peers=Object.values(Game.creeps).filter(p=>p.memory.role==='scout'&&p.memory.home===home).map(p=>p.name).sort();
  const zone=homeslots.length?homeslots[Math.max(0,peers.indexOf(c.name))%homeslots.length].sector:sector(home||here,m.block);
  const ordinaryTurn=(c.memory.surveyBurst||0)>=2;
  if(c.memory.surveyRetries)c.memory.surveyRetries=c.memory.surveyRetries.filter(entry=>entry.until>Game.time);
  const candidates=Object.keys(paths).filter(n=>n!==here&&!objective.homes.includes(n)&&!state.leases[n]&&
    (c.memory.scoutBlocked?.[n]||0)<=Game.time&&!c.memory.surveyRetries?.some(e=>e.from===here&&e.to===n)).map(n=>{
    const age=m.intel[n]?Game.time-m.intel[n].lastSeen:Infinity;
    const interval=horizon(n,reach[n]??paths[n],objective);
    const priority=objective.priority.has(n);
    // Unseen rooms precede periodic refresh in their class. Overdue work eventually outranks locality.
    const local=sector(n,m.block)===zone;
    // Reserve travel time before a refresh deadline without immediately reversing a recent entrance.
    const lastCrossing=c.memory.surveyTrack?.crossings.slice(-1)[0];
    const cooldown=slots.length<=1||lastCrossing?.from===n?250:90;
    const due=Math.max(cooldown,Math.min(priority?500:interval,interval*0.75)-paths[n]*35);
    // Use ticks overdue on a common scale so frequent adjacent deadlines cannot bury distant rooms.
    const score=Number.isFinite(age)
      ? age-due-paths[n]*12-(local?0:75)+(objective.strategic.has(n)?20:0)
      : 1000000-paths[n]*40-(local?0:375);
    return {n,priority,age,score,due};
  }).filter(v=>v.age>v.due);
  const general=candidates.some(v=>!v.priority);
  const recon=m.campaign?.recon;
  if(recon&&m.campaign?.home===home&&m.campaign.phase!=='recovery'&&(!ordinaryTurn||!candidates.length)&&
    !state.leases[recon]&&!m.intel[recon]?.npc&&(m.intel[recon]?.unsafeUntil||0)<=Game.time&&state.campaignAfter<=Game.time&&!Game.rooms[recon]&&territory.contains(recon,m.block)&&
    Game.time-(m.intel[recon]?.lastSeen??-Infinity)>3){
    const path=require('operations.corridor').search(c.pos,new RoomPosition(25,25,recon),20,m,home,recon,true,true);
    if(path?.path.length&&claim(c,m,recon,'campaign'))return;
    state.campaignAfter=Game.time+50;
  }
  candidates.sort((a,b)=>(ordinaryTurn?1:-1)*(Number(a.priority)-Number(b.priority))||Number(objective.interrupted.has(b.n))-Number(objective.interrupted.has(a.n))||b.score-a.score||a.n.localeCompare(b.n));
  const best=candidates[0];
  if(best&&claim(c,m,best.n,best.priority?'priority':'routine')&&ordinaryTurn&&!general)c.memory.surveyBurst=0;
}
module.exports={accepted,roster,infrastructureBusy,registry,clean,distances,objectives,horizon,sector,plan,schedule,wants,release,claim,progress,blockEdge,choose};
