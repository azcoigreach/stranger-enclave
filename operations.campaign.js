'use strict';
const corridor=require('operations.corridor');
const threat=require('defense.threat');
const territory=require('territory.policy');
const price=1200;
/** @returns {BodyPartConstant[]} */
function body(){return [MOVE,MOVE,MOVE,MOVE,MOVE,RANGED_ATTACK,RANGED_ATTACK,RANGED_ATTACK,HEAL,HEAL];}
/** @param {Room} room @param {IntelRecord} info */
function observe(room,info){
  if(!info.owner&&!info.hostiles?.some(p=>p.kind==='player'))return;
  if(room.controller?.my)return;
  const structures=room.find(FIND_STRUCTURES);
  info.campaignSurvey={tick:Game.time,safeUntil:room.controller?.safeMode?Game.time+room.controller.safeMode:0,
    towers:structures.filter(s=>s.structureType===STRUCTURE_TOWER).map(t=>({x:t.pos.x,y:t.pos.y,energy:t.store.energy,active:t.isActive?.()===false?false:undefined})),
    barriers:structures.filter(s=>s.structureType===STRUCTURE_RAMPART||s.structureType===STRUCTURE_WALL)
      .map(s=>({x:s.pos.x,y:s.pos.y,hits:s.hits})),
    spawns:structures.filter(s=>s.structureType===STRUCTURE_SPAWN).map(s=>({x:s.pos.x,y:s.pos.y,hits:s.hits,ready:s.spawning?.remainingTime||0})),
    refill:structures.reduce((sum,s)=>sum+([STRUCTURE_STORAGE,STRUCTURE_TERMINAL,STRUCTURE_CONTAINER].some(type=>s.structureType===type)&&'store' in s?s.store.energy||0:0),0)+
      room.find(FIND_HOSTILE_CREEPS).reduce((sum,c)=>sum+(c.store?.energy||0),0)};
}
/** @param {RoomPosition} p */
function point(p){return {x:p.x,y:p.y,roomName:p.roomName};}
/** @param {Campaign} c @param {BotMemory} memory */
function assess(c,memory){
  const info=memory.intel[c.room],survey=info?.campaignSurvey,home=Game.rooms[c.home],rally=new RoomPosition(c.rally.x,c.rally.y,c.home);
  const fail=(/** @type {string} */ reason,/** @type {string} */ signature=reason)=>({reason,signature});
  if(!survey||Game.time-survey.tick>5||!Game.rooms[c.room])return fail('FRESH_RECON_REQUIRED');
  if(survey.safeUntil>Game.time)return fail('ACTIVE_SAFE_MODE',String(survey.safeUntil));
  // Report the room objective alongside the exposed-creep option. Each funded
  // pair supplies 60 ranged damage/tick. Protected structures need a breach.
  const spawn=survey.spawns[0];
  if(spawn){
    const rampart=survey.barriers.find(b=>b.x===spawn.x&&b.y===spawn.y);
    const route=corridor.search(rally,new RoomPosition(spawn.x,spawn.y,c.room),3,memory,c.home,c.room,false);
    const firingTicks=Math.ceil(((rampart?.hits||0)+spawn.hits)/60);
    c.siege={tick:survey.tick,travel:route?.cost,barrierHits:rampart?.hits||0,firingTicks,
      reason:!route?'NO_FIRING_POSITION':firingTicks+(route?.cost||0)*2>=CREEP_LIFE_TIME?'EXCEEDS_SQUAD_LIFETIME':'REQUIRES_SIEGE_EXECUTION'};
  }else delete c.siege;
  const targets=(info.hostiles||[]).filter(p=>p.owner===c.owner).sort((a,b)=>Number(!b.attack&&!b.ranged)-Number(!a.attack&&!a.ranged)||a.hits-b.hits||a.id.localeCompare(b.id));
  const all=threat.strength(info.hostiles||[]);
  let reason=targets.length?'UNAFFORDABLE_DEFENSE':'NO_EXPOSED_OBJECTIVE';
  for(const target of targets){
    if(survey.barriers.some(b=>b.x===target.x&&b.y===target.y))continue;
    const pos=new RoomPosition(target.x,target.y,c.room);
    const inbound=corridor.search(rally,pos,3,memory,c.home,c.room,false);
    if(!inbound?.path.length){reason='APPROACH_BLOCKED';continue;}
    const end=inbound.path[inbound.path.length-1],out=corridor.search(end,rally,2,memory,c.home,c.room,false);
    if(!out){reason='RETREAT_BLOCKED';continue;}
    // Mobile defenders can close one plain tile per tick. Discount distant
    // support only if both the approach and the extraction finish first.
    const relevant=(info.hostiles||[]).filter(p=>p.id===target.id||
      [...inbound.path,...out.path].some(tile=>tile.roomName===c.room&&
        Math.max(Math.abs(p.x-tile.x),Math.abs(p.y-tile.y))<=4+inbound.cost+out.cost+Math.ceil(target.effectiveHits/60)));
    const enemies=threat.strength(relevant);
    c.approach=inbound.path.map(point);c.retreat=out.path.map(point);c.routeTick=Game.time;c.travel=inbound.cost;
    const fight=Math.ceil(target.effectiveHits/Math.max(1,60-enemies.heal));
    const lead=Math.min(Infinity,...survey.spawns.map(s=>s.ready+6+Math.max(Math.abs(s.x-target.x),Math.abs(s.y-target.y))));
    const tower=survey.towers.reduce((sum,t)=>{
      const closest=Math.min(...[...inbound.path,...out.path].filter(p=>p.roomName===c.room)
        .map(p=>Math.max(Math.abs(t.x-p.x),Math.abs(t.y-p.y))));
      const falloff=0.75*Math.min(1,Math.max(0,(closest-5)/15));
      return sum+(t.energy>=10||survey.refill>=10?TOWER_POWER_ATTACK*(1-falloff):0);
    },0);
    if(enemies.heal>=60||(tower+enemies.damage-48)*(fight+4)>500||fight+inbound.cost+out.cost>300||
      lead<fight&&enemies.damage>0)continue;
    const b=memory.colonies[c.home]?.budget,spawnCount=Object.values(Game.spawns).filter(s=>s.room.name===c.home).length;
    const busy=Object.values(Game.creeps).filter(a=>a.memory.home===c.home).reduce((n,a)=>n+a.body.length*3,0);
    if(!home?.controller?.my||home.find(FIND_HOSTILE_CREEPS).length||!b||!home.storage||
      home.storage.store.energy<require('economy.funding').protectedCash(memory.colonies[c.home],memory.colonies[c.home].campaignReserve ? 'campaign' : undefined,home.storage.store.energy)-(memory.colonies[c.home].campaignReserve||0)+c.budget-c.spent||
      home.energyCapacityAvailable<price||busy+(c.minimum-c.members.length)*30>spawnCount*1200)return fail('SPONSOR_CAPACITY');
    c.objective=target.id;
    return {reason:'VIABLE_DISRUPTION',signature:JSON.stringify([target.id,enemies.damage,enemies.heal,tower,lead,home.energyCapacityAvailable])};
  }
  return fail(reason,JSON.stringify([reason,targets.map(p=>p.id),all.damage,all.heal,survey.towers,survey.spawns]));
}
/** @param {Campaign} c @param {string} reason @param {BotMemory} memory */
function withdraw(c,reason,memory){
  c.phase='withdrawal';c.reason=reason;c.retry='NEW_VIABLE_OBJECTIVE_OR_CHANGED_DEFENSE';
  memory.colonies[c.home].campaignReserve=0;
}
/** @param {Campaign} c @param {BotMemory} memory */
function recon(c,memory){
  c.recon=c.room;
  const observer=Game.rooms[c.home]?.find(FIND_STRUCTURES).find(s=>s.structureType===STRUCTURE_OBSERVER&&s.my&&s.isActive());
  if(observer?.structureType===STRUCTURE_OBSERVER)observer.observeRoom(c.room);
}
/** @param {BotMemory} memory */
function update(memory){
  let c=memory.campaign;
  if(!c){
    for(const home of Object.keys(memory.colonies).sort()){
      const room=Game.rooms[home];if(!room?.controller?.my||!room.storage)continue;
      const player=room.controller.owner?.username;if(!player)continue;
      for(const name of Object.keys(memory.intel).sort()){
        const info=memory.intel[name],owner=info.owner||info.hostiles?.find(p=>p.kind==='player')?.owner;
        if(!owner||owner===player||!territory.contains(name,memory.block)||info.npc)continue;
        c=memory.campaign={home,room:name,owner,phase:'survey',reason:'ASSESSING',retry:'FRESH_SCOUT_SURVEY',signature:'',
          budget:2*price,spent:0,lossLimit:1,minimum:2,members:[],losses:0,rally:point(room.storage.pos),started:Game.time,progress:Game.time,bestHits:Number.MAX_SAFE_INTEGER};
        break;
      }
      if(c)break;
    }
  }
  if(!c||!territory.contains(c.room,memory.block)||!territory.contains(c.home,memory.block))return;
  if(['pressure','pressureStopped','handoff'].includes(c.phase)){recon(c,memory);return;}
  const team=c.members.map(n=>Game.creeps[n]).filter(a=>a&&!a.spawning);
  if(c.phase==='salvaging')return;
  const pending=(/** @type {string} */ name)=>Object.values(Game.spawns).some(s=>s.spawning?.name===name);
  c.losses=c.members.filter(n=>!Game.creeps[n]&&!pending(n)).length;
  const rally=new RoomPosition(c.rally.x,c.rally.y,c.home);
  if(c.phase==='withdrawal'){
    for(const a of team)move(a,rally,3,c,memory);
    if(team.every(a=>a.room.name===c.home&&a.pos.inRangeTo(rally,3)))c.phase='recovery';
    return;
  }
  recon(c,memory);
  if(require('operations.siege').update(c,memory,team))return;
  const committedObjective=c.objective;
  let decision=assess(c,memory);
  if(c.phase==='survey'&&decision.reason!=='VIABLE_DISRUPTION'){
    // A player's exposed remote economy is a separate objective with its own tower and route survey.
    for(const [name,info] of Object.entries(memory.intel).sort(([a],[b])=>a.localeCompare(b))){
      if(name===c.room||!territory.contains(name,memory.block)||info.npc||!info.hostiles?.some(p=>p.owner===c.owner&&(p.parts.work||p.parts.carry)))continue;
      const alternate={...c,room:name},result=assess(alternate,memory);
      if(result.reason==='VIABLE_DISRUPTION'){Object.assign(c,alternate);decision=result;break;}
    }
  }
  if(c.phase==='recovery'){
    if(decision.reason!=='VIABLE_DISRUPTION'||decision.signature===c.signature)return;
    if(team.length===c.minimum&&team.every(a=>a.hits===a.hitsMax&&(a.ticksToLive||0)>(c.travel||0)*2+50)){
      c.phase='assembly';c.reason=decision.reason;c.signature=decision.signature;c.progress=Game.time;c.started=Game.time;
      c.bestHits=Number.MAX_SAFE_INTEGER;
    }else if(c.members.every(n=>!Game.creeps[n]&&!pending(n))){
      c.phase='survey';c.members=[];c.spent=0;c.started=Game.time;c.losses=0;
    }else return;
  }
  if(c.phase==='survey'){
    c.reason=decision.reason;c.retry=decision.reason==='ACTIVE_SAFE_MODE'?'OBSERVED_SAFE_MODE_EXPIRY':decision.reason==='SPONSOR_CAPACITY'?'FUNDED_SPONSOR_AND_FREE_SPAWN_TIME':'FRESH_SURVEY_WITH_VIABLE_OBJECTIVE';
    if(decision.reason!=='VIABLE_DISRUPTION')return;
    c.phase='assembly';c.started=Game.time;c.signature=decision.signature;c.progress=Game.time;c.bestHits=Number.MAX_SAFE_INTEGER;
    memory.colonies[c.home].campaignReserve=c.budget;
  }
  if(c.phase==='engagement'&&memory.intel[c.room]?.lastSeen===Game.time&&committedObjective&&
    !memory.intel[c.room].hostiles?.some(p=>p.id===committedObjective)){
    withdraw(c,'OBJECTIVE_CLEARED',memory);return;
  }
  if(decision.reason!=='VIABLE_DISRUPTION'||c.losses>=c.lossLimit||Game.time-c.started>700||
    team.some(a=>a.getActiveBodyparts(HEAL)<2||a.hits<a.hitsMax*0.7)){
    if(decision.reason!=='VIABLE_DISRUPTION')c.signature=decision.signature;
    withdraw(c,decision.reason!=='VIABLE_DISRUPTION'?decision.reason:c.losses?'SQUAD_LOSS':'SQUAD_UNFIT',memory);return;
  }
  if(c.phase==='assembly'){
    for(const a of team)move(a,rally,2,c,memory);
    if(team.length<c.minimum||team.some(a=>a.room.name!==c.home||!a.pos.inRangeTo(rally,2)))return;
    c.phase='travel';c.progress=Game.time;
  }
  const target=Game.getObjectById(/** @type {Id<Creep>} */(c.objective));
  if(!target)return;
  if(team.every(a=>a.room.name===c.room)&&team.some(a=>a.pos.inRangeTo(target,3)))c.phase='engagement';
  for(const a of team){
    const hurt=team.filter(b=>b.hits<b.hitsMax&&a.pos.inRangeTo(b,3)).sort((x,y)=>x.hits-y.hits)[0];
    if(hurt){if(a.pos.isNearTo(hurt))a.heal(hurt);else a.rangedHeal(hurt);}
    if(a.pos.inRangeTo(target,3)&&a.room.name===c.room)a.rangedAttack(target);
    else if(team.every(b=>!b.fatigue))move(a,target.pos,3,c,memory);
  }
  if(c.phase==='engagement'&&target.hits<c.bestHits){c.bestHits=target.hits;c.progress=Game.time;}
  if(Game.time-c.progress>Math.max(30,(c.travel||0)*2+15))withdraw(c,'STALLED_PROGRESS',memory);
}
/** @param {Creep} a @param {RoomPosition} dest @param {number} range @param {Campaign} c @param {BotMemory} memory */
function move(a,dest,range,c,memory){
  if(a.fatigue||a.room.name===dest.roomName&&a.pos.inRangeTo(dest,range))return;
  const route=corridor.search(a.pos,dest,range,memory,c.home,c.room,true,c.phase==='withdrawal');
  if(route?.path.length){a.moveByPath(route.path);return;}
  if(c.phase!=='withdrawal')return;
  // Inside an attack radius the strict avoidance matrix can surround the
  // origin. Step along a complete exit only if the next tile is no closer.
  const escape=corridor.search(a.pos,dest,range,memory,c.home,c.room,true);
  const next=escape?.path[0],hostiles=a.room.find(FIND_HOSTILE_CREEPS);
  if(next&&(next.roomName!==a.room.name||hostiles.every(e=>next.getRangeTo(e)>=a.pos.getRangeTo(e)))){
    a.moveByPath(escape.path);return;
  }
  require('defense.civilian').flee(a,memory);
}
/** @param {ColonySnapshot} colony @param {BotMemory} memory @returns {SpawnRequest|null} */
function request(colony,memory){
  const c=memory.campaign;
  if(!c||!territory.contains(c.room,memory.block)||c.phase!=='assembly'||c.home!==colony.room.name||c.members.length>=c.minimum||c.budget-c.spent<(c.assault&&c.members.length===2?750:price)||colony.hostiles.length)return null;
  if(c.assault&&c.members.length===2)return {role:'campaignSapper',body:[...Array(5).fill(WORK),...Array(5).fill(MOVE)],targetRoom:c.room,priority:8,reason:'FUNDED_BREACH'};
  return {role:'campaignSkirmisher',body:body(),targetRoom:c.room,priority:8,reason:c.reason};
}
const campaignRoles=new Set(['campaignSkirmisher','campaignSapper','pressureEscort','pressureClaimer','salvageHauler']);
/** @param {Creep} creep @param {BotMemory} memory */
function orphaned(creep,memory){
  if(!campaignRoles.has(creep.memory.role||''))return false;
  const c=memory.campaign;
  return !c||!territory.contains(c.room,memory.block)||
    !(c.members?.includes(creep.name)||c.pressure?.roster?.[creep.name]||c.salvage?.actors[creep.name]);
}
module.exports={orphaned,observe,assess,update,request,move,withdraw};
