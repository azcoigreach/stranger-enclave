'use strict';
const config=require('core.config').defense;

/** Match only our accepted shots against the next room event log. Never infer
 * damage from a forecast, an attack return code or an enemy disappearing.
 * @param {DefenseIncident} s @param {string} room */
function settle(s,room){
  const shots=s.shots;
  if(!shots || shots.tick===Game.time)return;
  delete s.shots;
  if(shots.tick!==Game.time-1)return;
  for(const e of Game.rooms[room]?.getEventLog()||[]){
    if(e.event!==EVENT_ATTACK || e.data.attackType===EVENT_ATTACK_TYPE_HIT_BACK)continue;
    const shot=shots.byId[e.objectId];
    if(!shot || shot.target!==e.data.targetId)continue;
    if(shot.tower)s.towerEnergy=(s.towerEnergy||0)+TOWER_ENERGY_COST;
    if(e.data.damage>0)s.firstDamage??=shots.tick;
    delete shots.byId[e.objectId];
  }
}

/** @param {DefenseIncident|undefined} s @param {Creep|StructureTower} actor @param {Creep} target */
function fired(s,actor,target){
  if(!s || s.mode==='clear')return;
  if(!s.shots || s.shots.tick!==Game.time)s.shots={tick:Game.time,byId:{}};
  const tower='structureType' in actor;
  s.shots.byId[actor.id]={target:target.id,tower};
  if(!tower){
    const p=s.progress?.[actor.name];
    if(p && p.tick===Game.time && p.arrivedAt!==undefined){
      p.phase='engaged';
      delete p.retryAt;delete p.waits;
    }
  }
}

/** Refresh only this incident's assigned responders. An accepted move is
 * still a failed step if a ready actor stays put on the next observation.
 * @param {DefenseIncident} s @param {string} room @param {BotMemory} memory */
function observe(s,room,memory){
  settle(s,room);
  const old=s.progress;
  if(s.mode==='clear'){delete s.progress;return;}
  /** @type {Record<string,DefenseProgress>} */
  const next={};
  const focus=s.focus && memory.intel[room]?.hostiles?.find(p=>p.id===s.focus?.id);
  for(const id of s.assigned){
    const c=Game.creeps[id],prior=old?.[id];
    if(prior?.tick===Game.time){next[id]=prior;continue;}
    const prev=prior?.tick===Game.time-1?prior:undefined;
    const eta=s.arrivals?.[id]??s.eta;
    const expectedAt=prev?.expectedAt??(eta===undefined?undefined:Game.time+eta);
    if(!c||c.spawning){
      next[id]={phase:'spawning',expectedAt,tick:Game.time};continue;
    }
    const arrivedAt=c.room.name===room?prev?.arrivedAt??Game.time:undefined;
    // Crossing an exit is not the same as reaching weapons range. Do not
    // penalize a unit deliberately holding its rally position.
    const ranged=c.getActiveBodyparts(RANGED_ATTACK)||!c.getActiveBodyparts(ATTACK)&&c.getActiveBodyparts(HEAL);
    const range=s.rally?config.stagingRange:ranged?3:1;
    if(arrivedAt!==undefined && (eta===0 || eta===undefined ||
        focus && c.pos.getRangeTo(focus.x,focus.y)<=range)){
      next[id]={phase:'onStation',expectedAt,tick:Game.time,arrivedAt};
      continue;
    }
    const pos=c.room.name+'/'+c.pos.x+'/'+c.pos.y;
    const same=prev?.pos===pos;
    const waits=same?(prev.waits||0)+Number(!!prev.attempted):0;
    const stalled=waits>=config.stallTicks;
    if(stalled && prev?.phase!=='stalled')s.stalls=(s.stalls||0)+1;
    next[id]={phase:stalled?'stalled':'traveling',pos,waits,tick:Game.time,expectedAt,arrivedAt,
      retryAt:stalled?prev?.retryAt:undefined};
  }
  // A wounded responder can leave the active team while it recovers.
  for(const id of Object.keys(old||{})){
    if(next[id])continue;
    const c=Game.creeps[id];
    if(c&&!c.spawning&&c.hits<c.hitsMax&&(!c.memory.defenseRoom||c.memory.defenseRoom===room) &&
      require('defense.threat').needsRecovery(c,require('defense.threat').profile(c),memory.intel[c.room.name]?.hostiles||[]))
      next[id]={phase:'recovering',tick:Game.time};
  }
  if(Object.keys(next).length)s.progress=next;
  else delete s.progress;
}

/** Defer only the travel intent. Threat assessment and combat still
 * run every tick and movement or a new assignment clears the delay.
 * @param {Creep} creep @param {BotMemory} memory @param {RoomPosition} target */
function defer(creep,memory,target){
  const room=creep.memory.defenseRoom;
  if(!room||target.roomName!==room)return false;
  const p=memory.defense?.rooms[room]?.progress?.[creep.name];
  if(!p||p.tick!==Game.time||p.phase!=='traveling'&&p.phase!=='stalled')return false;
  if(p.phase==='stalled'){
    if(p.retryAt && p.retryAt>Game.time)return true;
    p.retryAt=Game.time+config.blockedRetry;
  }
  p.attempted=true;
  return false;
}

module.exports={observe,fired,defer};
