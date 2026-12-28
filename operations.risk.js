'use strict';
const config=require('core.config');
const keeper=require('movement.keeper');
const threat=require('defense.threat');

/** A tower with no energy or a disabled controller cannot shoot.
 * @param {IntelRecord} info */
function tower(info){
  return info.scoutTower||info.campaignSurvey?.towers.some(t=>t.energy>=10&&t.active!==false);
}
/** @param {IntelRecord|undefined} info @param {boolean} [objective] */
function towerClosed(info,objective=false){
  return !!info&&tower(info)&&(!objective||Game.time-info.lastSeen<config.intervals.scoutEvidence);
}
/** A scout may route around a visible player. Never override an independent
 * warning, unseen armed contact or NPC restriction with this exception.
 * @param {IntelRecord} info @param {boolean} [objective] */
function allowed(info,objective=false){
  if(info.npc)return keeper.permitted(info)&&!tower(info);
  if(info.npcState?.roaming&&(!objective||Game.time-info.lastSeen<config.intervals.scoutEvidence))return false;
  if(towerClosed(info,objective))return false;
  if((info.unsafeUntil||0)<=Game.time)return true;
  return info.scoutPlayerUntil===info.unsafeUntil && (info.lastSeen===Game.time||!info.hostiles?.some(threat.armedProfile));
}
/** @param {CombatProfile} p */
function radius(p){return (p.ranged?3:1)+(p.move&&p.fatigue===0?1:0);}
/** @param {IntelRecord|undefined} info @param {{x:number,y:number}} pos */
function exposed(info,pos){
  return keeper.unsafe(info,pos)||info?.lastSeen===Game.time&&info.hostiles?.some(p=>threat.armedProfile(p)&&
    Math.max(Math.abs(pos.x-p.x),Math.abs(pos.y-p.y))<=radius(p));
}
/** @param {IntelRecord|undefined} info */
function hazards(info){
  const weapons=info?.lastSeen===Game.time?info.hostiles?.filter(threat.armedProfile).map(p=>[p.x,p.y,radius(p)].join(',')).join(';')||'':'';
  return (keeper.field(info)?.key||'')+weapons;
}
/** Block a departure when the corresponding visible entry is in range.
 * @param {string} from @param {string} to @param {IntelRecord|undefined} info @param {CostMatrix} matrix */
function crossing(from,to,info,matrix){
  if(from===to||!hazards(info))return;
  const exits=Game.map.describeExits(from);
  for(let i=0;i<50;i++){
    if(exits?.[1]===to&&exposed(info,{x:i,y:49}))matrix.set(i,0,255);
    if(exits?.[3]===to&&exposed(info,{x:0,y:i}))matrix.set(49,i,255);
    if(exits?.[5]===to&&exposed(info,{x:i,y:0}))matrix.set(i,49,255);
    if(exits?.[7]===to&&exposed(info,{x:49,y:i}))matrix.set(0,i,255);
  }
}
/** @param {IntelRecord|undefined} info @param {CostMatrix} matrix */
function mask(info,matrix){
  keeper.mask(info,matrix);
  if(info?.lastSeen!==Game.time)return;
  for(const p of info.hostiles||[]){
    if(!threat.armedProfile(p))continue;
    const r=radius(p);
    for(let x=Math.max(0,p.x-r);x<=Math.min(49,p.x+r);x++)
      for(let y=Math.max(0,p.y-r);y<=Math.min(49,p.y+r);y++)matrix.set(x,y,255);
  }
}
/** Match the actual victim. Absence of a log after vision loss proves nothing.
 * @param {Room|undefined} room @param {string} victim */
function attack(room,victim){
  for(const e of room?.getEventLog?.()||[]){
    if(e.event!==EVENT_ATTACK||e.data.targetId!==victim||!e.data.damage)continue;
    const attacker=Game.getObjectById(/** @type {Id<Structure>} */(e.objectId));
    return attacker?.structureType===STRUCTURE_TOWER?'TOWER':'ATTACK';
  }
}
/** Store one incident per directed entrance, plus the latest room observation.
 * A suspected loss without an entrance cannot veto every approach.
 * @param {BotMemory} m @param {string} room @param {string|undefined} from @param {string} reason */
function record(m,room,from,reason){
  const info=m.intel[room],state=m.survey;
  if(!state||!info)return;
  const edge=from&&from+'/'+room;
  const prior=edge?state.incidents?.[edge]:info.scoutIncident;
  const limits=config.intervals;
  const strikes=prior&&Game.time-prior.tick<limits.scoutEvidence?Math.min(4,prior.strikes+1):1;
  const delay=reason==='TOWER'?limits.scoutTower:reason==='MISSING'?limits.scoutMissing:limits.scoutDamage;
  const until=Game.time+Math.min(limits.scoutEvidence,delay*2**(strikes-1));
  // Unexplained disappearances restrict just the last observed direction.
  info.scoutIncident={tick:Game.time,reason,strikes,until:edge?until:Game.time,from};
  const expiry=Game.time+limits.scoutEvidence;
  if(state.nextIncidentExpiry===0||state.nextIncidentExpiry&&state.nextIncidentExpiry>expiry)
    state.nextIncidentExpiry=expiry;
  if(edge){
    (state.incidents||={})[edge]={tick:Game.time,reason,strikes,until};
    state.edges[edge]=Math.max(state.edges[edge]||0,until);
  }
}
/** @param {CreepMemory} cm @param {BotMemory} m */
function missing(cm,m){
  const w=cm.scoutWatch;
  if(!w||w.tick!==Game.time-1||cm.task==='RECYCLE'||cm.task==='SCOUT_RECYCLE')return;
  const observed=attack(Game.rooms[w.room],w.id);
  if(!observed&&w.ttl<=1)return;
  record(m,w.room,w.from,observed||'MISSING');
}
/** One previous tick per scout survives resets. Require a live healthy
 * crossing before retiring a loss streak, never clear an unrelated block.
 * @param {Creep} c @param {BotMemory} m */
function watch(c,m){
  const cm=c.memory,prior=cm.scoutWatch,room=c.room.name,info=m.intel[room];
  const entry=cm.surveyTrack?.crossings.slice(-1)[0],from=entry?.to===room?entry.from:undefined;
  const current={id:c.id,tick:Game.time,room,from,ttl:c.ticksToLive??CREEP_LIFE_TIME,hits:c.hits};
  cm.scoutWatch=current;
  if(!info)return false;
  const hurt=prior&&prior.id===c.id&&prior.tick===Game.time-1&&prior.hits>c.hits;
  const observed=attack(c.room,c.id);
  if(hurt||observed){
    // Hits can resolve on the departure side of a crossing.
    if(!observed&&prior&&prior.room!==room)record(m,prior.room,prior.from,attack(Game.rooms[prior.room],c.id)||'DAMAGE');
    else record(m,room,from,observed||'DAMAGE');
    return true;
  }
  const edge=from&&from+'/'+room,incident=edge&&m.survey?.incidents?.[edge];
  if(incident&&incident.until<=Game.time&&entry&&entry.tick>=incident.until&&
      info.lastSeen===Game.time&&allowed(info)&&!info.hostiles?.some(threat.armedProfile)){
    delete m.survey?.incidents?.[edge];
    if(info.scoutIncident&&info.scoutIncident.from===from&&info.scoutIncident.until<=Game.time)delete info.scoutIncident;
  }
  return !!exposed(info,c.pos);
}
// The first cleanup after migration and the next expected expiry are
// the only times we need to scan rooms without vision. Zero means idle.
/** @param {BotMemory} m @param {RegionalSurvey} state */
function expire(m,state){
  if((state.nextIncidentExpiry||0)>Game.time)return;
  if(state.nextIncidentExpiry===0&&!Object.keys(state.incidents||{}).length)return;
  let next=Infinity;
  for(const info of Object.values(m.intel)){
    if(!info.scoutIncident)continue;
    const expiry=info.scoutIncident.tick+config.intervals.scoutEvidence;
    if(expiry<=Game.time)delete info.scoutIncident;
    else next=Math.min(next,expiry);
  }
  for(const [edge,incident] of Object.entries(state.incidents||{})){
    const expiry=incident.tick+config.intervals.scoutEvidence;
    if(expiry<=Game.time)delete state.incidents?.[edge];
    else next=Math.min(next,expiry);
  }
  state.nextIncidentExpiry=next===Infinity?0:next;
}
module.exports={towerClosed,expire,allowed,tower,hazards,crossing,mask,exposed,watch,missing};
