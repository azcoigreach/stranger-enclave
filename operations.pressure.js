'use strict';
const corridor=require('operations.corridor');
const territory=require('territory.policy');
const combat=require('operations.campaign');
/** @param {Campaign} c */
function escorts(c){
  return [...c.members,...Object.keys(c.pressure?.roster||{})].map(n=>Game.creeps[n]).filter(b=>b&&!b.spawning&&
    b.getActiveBodyparts(RANGED_ATTACK)>0&&b.getActiveBodyparts(HEAL)>0&&b.hits>=b.hitsMax*0.75);
}
/** @param {Campaign} c @param {BotMemory} m @param {string} reason */
function stop(c,m,reason){
  const p=c.pressure;if(!p)return;
  m.colonies[c.home].campaignReserve=Math.max(0,(m.colonies[c.home].campaignReserve||0)-(p.limit-p.spent));
  c.phase='pressureStopped';p.reason=c.reason=reason;c.retry='NEW_OWNERSHIP_OR_CLEARANCE';
}
/** @param {Campaign} c @param {BotMemory} m */
function recall(c,m){
  for(const name of new Set([...c.members,...Object.keys(c.pressure?.roster||{})])){
    const b=Game.creeps[name];if(b&&!b.spawning)combat.move(b,new RoomPosition(c.rally.x,c.rally.y,c.home),3,c,m);
  }
}
/** @param {BotMemory} m */
function update(m){
  const c=m.campaign;if(!c||!territory.contains(c.room,m.block)||!territory.contains(c.home,m.block))return;
  let p=c.pressure;
  const room=Game.rooms[c.room],ctrl=room?.controller,info=m.intel[c.room],home=Game.rooms[c.home];
  const observedNeutral=Boolean(ctrl&&!ctrl.owner&&ctrl.level===0&&info?.lastSeen===Game.time);
  if(c.phase==='handoff'||c.phase==='pressureStopped'&&!observedNeutral){
    recall(c,m);
    if(c.phase==='handoff'&&[...c.members,...Object.keys(p?.roster||{})].every(n=>!Game.creeps[n]||Game.creeps[n].room.name===c.home)){
      m.lastPressureCampaign=c;delete m.campaign;
    }
    return;
  }
  if(c.logisticsPending||!p&&!(['secured','recovery'].includes(c.phase)||c.phase==='withdrawal'&&c.reason==='OBJECTIVE_CLEARED'))return;
  if(!room||!ctrl||info?.lastSeen!==Game.time){if(p){p.reason='PRESSURE_RECON';c.recon=c.room;recall(c,m);}return;}
  if(!p){
    if(ctrl.owner?.username!==c.owner||ctrl.safeMode||info.hostiles?.length||!home?.storage||
      room.find(FIND_STRUCTURES).some(s=>s.structureType===STRUCTURE_SPAWN||s.structureType===STRUCTURE_TOWER&&!s.my&&s.store.energy>=10))return;
    const guards=escorts(c);if(!guards.some(b=>b.room.name===c.room))return;
    const route=corridor.search(home.storage.pos,ctrl.pos,1,m,c.home,c.room,false);if(!route)return;
    const claims=Math.min(12,Math.floor(home.energyCapacityAvailable/650));
    const wave=claims*650,limit=wave*3+2400;
    const budget=m.colonies[c.home]?.budget;
    if(!claims||!budget||home.storage.store.energy<require('economy.funding').protectedCash(m.colonies[c.home])+limit||route.cost+2>=CREEP_CLAIM_LIFE_TIME)return;
    p=c.pressure={claims,cost:wave,guardCost:1200,limit,spent:0,attempts:0,next:Game.time,lastSeen:Game.time,level:ctrl.level,
      owner:ctrl.owner.username,deadline:Game.time+ctrl.ticksToDowngrade,blocked:ctrl.upgradeBlocked||0,reason:'PRESSURE_FUNDED',roster:{},losses:0};
    p.initialEscorts=Object.fromEntries(guards.map(b=>[b.name,Game.time+(b.ticksToLive||0)]));
    c.phase='pressure';c.budget+=limit;c.travel=route.cost;m.colonies[c.home].campaignReserve=(m.colonies[c.home].campaignReserve||0)+limit;
  }
  const previous=p.level,deadline=Game.time+(ctrl.ticksToDowngrade||0),oldDeadline=p.deadline;
  const lastSeen=p.lastSeen;
  p.lastSeen=Game.time;p.level=ctrl.level;p.owner=ctrl.owner?.username;p.deadline=deadline;p.blocked=ctrl.upgradeBlocked||0;
  if(previous!==p.level)p.transition={tick:Game.time,from:previous,to:p.level};
  if(!ctrl.owner&&ctrl.level===0){
    if(c.phase!=='pressureStopped')stop(c,m,'OBSERVED_NEUTRALITY');
    c.reason=p.reason='OBSERVED_NEUTRALITY';c.phase='handoff';p.neutral=Game.time;
    const handoff=require('expansion.mission').considerNeutral(m,c.room);
    p.ranking=handoff.ranking;p.funding=handoff.funding;
    recall(c,m);return;
  }
  if(ctrl.owner?.username!==c.owner||ctrl.safeMode||info.hostiles?.length||home?.find(FIND_HOSTILE_CREEPS).length||
    room.find(FIND_STRUCTURES).some(s=>s.structureType===STRUCTURE_SPAWN||s.structureType===STRUCTURE_TOWER&&s.store.energy>=10)){
    stop(c,m,'PRESSURE_DEFENSE_OR_OWNERSHIP_CHANGED');recall(c,m);return;
  }
  if(previous===p.level&&lastSeen<Game.time&&deadline>oldDeadline+1){
    stop(c,m,'HOSTILE_UPGRADES_RESUMED');recall(c,m);return;
  }
  for(const [name,expires] of Object.entries(p.initialEscorts||{})){
    if(!Game.creeps[name]&&p.initialEscorts){if(Game.time<expires)p.losses++;delete p.initialEscorts[name];}
  }
  for(const [name,entry] of Object.entries(p.roster)){
    const b=Game.creeps[name];
    if(b){if(b.ticksToLive)entry.expires=Game.time+b.ticksToLive;continue;}
    if(Object.values(Game.spawns).some(s=>s.spawning?.name===name))continue;
    if(Game.time<entry.expires)p.losses++;
    delete p.roster[name];
  }
  if(p.losses>=c.lossLimit){stop(c,m,'PRESSURE_LOSS_LIMIT');return;}
  const guards=escorts(c);
  for(const b of guards)combat.move(b,ctrl.pos,3,c,m);
  const guard=guards.some(b=>b.room.name===c.room&&b.pos.inRangeTo(ctrl,4));
  const claimers=Object.keys(p.roster).map(n=>Game.creeps[n]).filter(b=>b&&!b.spawning&&b.memory.role==='pressureClaimer');
  if(p.lastAttempt!==undefined&&Game.time===p.lastAttempt+1&&p.result===OK&&!ctrl.upgradeBlocked&&p.level===previous&&oldDeadline===deadline){
    stop(c,m,'ATTACK_UNCONFIRMED');return;
  }
  p.next=Math.max(p.next,Game.time+(ctrl.upgradeBlocked||0));
  p.reason=ctrl.upgradeBlocked?'WAIT_UPGRADE_BLOCK':!guard?'WAIT_ESCORT':!claimers.length?'WAIT_FUNDED_CLAIMER':'APPROACH_CONTROLLER';
  if(!guard){
    for(const b of claimers)combat.move(b,new RoomPosition(c.rally.x,c.rally.y,c.home),2,c,m);
    return;
  }
  for(const b of claimers){
    if(!b.pos.isNearTo(ctrl)){combat.move(b,ctrl.pos,1,c,m);continue;}
    if(Game.time<p.next||p.lastAttempt===Game.time)continue;
    p.lastAttempt=Game.time;p.result=b.attackController(ctrl);p.attempts++;
    p.reason=p.result===OK?'ATTACK_INTENT':'ATTACK_REJECTED';p.next=Game.time+1;
    if(p.result!==OK&&p.result!==ERR_TIRED){stop(c,m,'INVALID_CONTROLLER_ACTION');}
    break;
  }
  if(!claimers.length&&!Object.values(p.roster).some(r=>r.role==='pressureClaimer')&&p.limit-p.spent<p.cost&&
    ctrl.ticksToDowngrade>(ctrl.upgradeBlocked||0)+10){stop(c,m,'PRESSURE_BUDGET_EXHAUSTED');}
}
/** @param {ColonySnapshot} colony @param {BotMemory} m @returns {SpawnRequest|null} */
function request(colony,m){
  const c=m.campaign,p=c?.pressure;
  if(!c||!p||c.phase!=='pressure'||c.home!==colony.room.name||p.lastSeen!==Game.time||colony.hostiles.length)return null;
  const lead=(c.travel||0)+30;
  const replacement=!escorts(c).some(b=>(b.ticksToLive||0)>lead+20);
  const role=replacement?'pressureEscort':'pressureClaimer';
  const cost=replacement?p.guardCost:p.cost;
  if(p.spent+cost>p.limit||c.spent+cost>c.budget||Object.values(p.roster).some(r=>r.role===role&&r.expires>Math.max(Game.time+lead,p.next)))return null;
  if(!replacement&&(p.next>Game.time+lead+p.claims*6||p.deadline<=Math.max(p.next,Game.time+lead+p.claims*6)))return null;
  return {role,body:replacement?[MOVE,MOVE,MOVE,MOVE,MOVE,RANGED_ATTACK,RANGED_ATTACK,RANGED_ATTACK,HEAL,HEAL]:
    [...Array(p.claims).fill(CLAIM),...Array(p.claims).fill(MOVE)],targetRoom:c.room,priority:8,reason:p.reason};
}
module.exports={update,request};
