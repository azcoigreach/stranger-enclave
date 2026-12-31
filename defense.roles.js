'use strict';
const territory=require('territory.policy');
const threat=require('defense.threat');
const movement=require('defense.movement');
/** A defender never chases beyond its assigned room. A lost
 * advantage causes retreat; pending reinforcements are not counted as cover.
 * @param {Creep} creep @param {BotMemory} memory @param {WorkerTurn} [work] */
function run(creep,memory,work={}){
  if(creep.spawning||!territory.operational(creep.room.name,memory.block))return;
  const jobs=work.assignments ||= require('core.assignments').create(memory,work.evacuated);
  if(jobs.taken(creep.name))return;
  const name=creep.memory.defenseRoom,incident=name&&territory.contains(name,memory.block)&&memory.defense?.rooms[name];
  const reserve=!name||!incident||incident.mode==='clear'||incident.mode==='tower'||
    (!incident.assigned.includes(creep.name)&&incident.reason!=='AWAIT_FRESH_VISION'&&
      !(incident.reason==='VERIFYING_CLEARANCE'&&creep.room.name===name));
  if(reserve){
    jobs.end(creep.name,incident&&(incident.mode==='clear'||incident.mode==='tower')?'COMPLETE':'INVALID');
    delete creep.memory.defenseRoom;
  }else jobs.mission(creep,'DEFEND',name,incident.since);
  const profile=threat.profile(creep);
  const supporting=incident&&incident.coordinated&&memory.defense?.tick===Game.time&&
    incident.assigned.includes(creep.name)&&threat.medic(creep);
  if(!supporting&&profile.heal>0&&creep.hits<creep.hitsMax)creep.memory.lastAction=creep.heal(creep);
  if(!supporting&&threat.needsRecovery(creep,profile,memory.intel[creep.room.name]?.hostiles||[])){
    creep.memory.task='DEFENSE_RECOVER';
    const enemies=creep.room.find(FIND_HOSTILE_CREEPS);
    const shot=territory.contains(creep.room.name,memory.block)&&profile.ranged && threat.targets(enemies,creep.room).find(c=>creep.pos.inRangeTo(c,3));
    if(shot){
      creep.memory.lastAction=creep.rangedAttack(shot);
      if(creep.memory.lastAction===OK)require('defense.coverage').fired(memory.defense?.rooms[creep.room.name],creep,shot);
    }
    if(profile.heal){
      creep.memory.lastMove=movement.disengage(creep,enemies);
      if(creep.memory.lastMove!==ERR_NO_PATH)return;
    }
    retreat(creep,memory);return;
  }
  if(reserve){
    creep.memory.task='DEFENSE_RESERVE';retreat(creep,memory);return;
  }
  const info=memory.intel[name],room=Game.rooms[name],target=room&&threat.targets(room.find(FIND_HOSTILE_CREEPS),room)[0];
  if(!target){
    if(info?.hostiles?.length&&!threat.holds(profile,info.hostiles,50)){creep.memory.task='DEFENSE_RETREAT';retreat(creep,memory);return;}
    creep.memory.task='DEFENSE_VERIFY_CLEARANCE';
    if(creep.room.name!==name)creep.memory.lastMove=movement.move(creep,new RoomPosition(25,25,name),20,memory,true);
    return;
  }
  const coordinated=room.controller?.my&&memory.defense?.tick===Game.time&&incident.coordinated;
  const finishing=incident.reason==='VERIFYING_CLEARANCE'&&!info?.hostiles?.some(threat.armedProfile);
  if(!incident.assigned.includes(creep.name)||!coordinated&&!finishing&&!threat.holds(profile,info?.hostiles||[],0)){
    creep.memory.task='DEFENSE_RETREAT';retreat(creep,memory);return;
  }
  creep.memory.task=creep.room.name===name?'DEFENSE_ENGAGE':'DEFENSE_INTERCEPT';
  if(profile.heal&&!profile.attack){
    const ally=incident.assigned.map(n=>Game.creeps[n])
      .filter(c=>c&&c!==creep&&!c.spawning&&c.room.name===creep.room.name&&threat.armed(c))
      .sort((a,b)=>a.hits/a.hitsMax-b.hits/b.hitsMax||creep.pos.getRangeTo(a)-creep.pos.getRangeTo(b))[0];
    if(supporting&&creep.hits<creep.hitsMax&&(!ally||!creep.pos.inRangeTo(ally,1)||
      creep.hits/creep.hitsMax<=ally.hits/ally.hitsMax))creep.memory.lastAction=creep.heal(creep);
    else if(ally&&(supporting||creep.hits===creep.hitsMax)){
      if(creep.pos.inRangeTo(ally,1)&&(!profile.ranged||ally.hits<ally.hitsMax))creep.memory.lastAction=creep.heal(ally);
      else if(!profile.ranged&&creep.pos.inRangeTo(ally,3))creep.memory.lastAction=creep.rangedHeal(ally);
    }
    if(!profile.ranged){
      creep.memory.task='DEFENSE_SUPPORT';
      if(ally)creep.memory.lastMove=movement.move(creep,ally.pos,1,memory,true);
      else creep.memory.lastMove=movement.move(creep,target.pos,require('core.config').defense.stagingRange,memory,true);
      return;
    }
  }
  const range=profile.ranged?3:1;
  if(creep.room.name===name&&creep.pos.inRangeTo(target,range)){
    creep.memory.lastAction=profile.ranged?creep.rangedAttack(target):creep.attack(target);
    if(creep.memory.lastAction===OK)require('defense.coverage').fired(incident,creep,target);
  }
  if(coordinated&&incident.rally){
    creep.memory.task='DEFENSE_ASSEMBLE';
    const stage=require('core.config').defense.stagingRange;
    // Fighters arriving from opposite sides can both be staged but too far
    // apart to share a medic. Close the gap once the medic is staged too.
    const medic=incident.assigned.map(n=>Game.creeps[n]).find(c=>c&&!c.spawning&&c.room.name===name&&
      !threat.armed(c)&&c.getActiveBodyparts(HEAL)>0&&c.pos.inRangeTo(target,stage));
    creep.memory.lastMove=medic&&creep.room.name===name&&creep.pos.inRangeTo(target,stage)
      ?movement.move(creep,medic.pos,1,memory,true):movement.move(creep,target.pos,stage,memory,true);
    return;
  }
  const civilian=incident.mode==='escort'&&Object.values(Game.creeps).filter(c=>c.memory.evacuation&&c.room.name===name&&!c.spawning)
    .sort((a,b)=>creep.pos.getRangeTo(a)-creep.pos.getRangeTo(b)||a.name.localeCompare(b.name))[0];
  if(civilian&&creep.room.name===name){
    creep.memory.task='DEFENSE_ESCORT';
    if(profile.heal>0&&creep.hits===creep.hitsMax&&civilian.hits<civilian.hitsMax&&creep.pos.inRangeTo(civilian,1))creep.memory.lastAction=creep.heal(civilian);
    creep.memory.lastMove=movement.move(creep,civilian.pos,1,memory,true);
  }else creep.memory.lastMove=movement.move(creep,target.pos,range,memory,true);
}
/** @param {Creep} creep @param {BotMemory} memory */
function retreat(creep,memory){
  const home=creep.memory.home||'',username=movement.username(creep,memory);
  const room=[home,...Object.values(Game.map.describeExits(creep.room.name)||{}).sort()]
    .find(n=>movement.safe(n,memory,username));
  if(room&&room!==creep.room.name){
    creep.memory.lastMove=movement.move(creep,new RoomPosition(25,25,room),20,memory);
    if(creep.memory.lastMove!==ERR_NO_PATH)return;
    creep.memory.lastMove=movement.disengage(creep,creep.room.find(FIND_HOSTILE_CREEPS));
  }else if(room===creep.room.name){const anchor=creep.room.storage?.pos||Object.values(Game.spawns).find(s=>s.room.name===room)?.pos;
    if(anchor)require('movement.remote').park(creep,anchor,memory);}
  else require('defense.civilian').flee(creep,memory);
}
module.exports={run};
