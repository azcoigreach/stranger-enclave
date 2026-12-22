'use strict';
const territory = require('territory.policy');
const movement = require('movement.remote');
const intel = require('territory.intel');
const ranking = require('operations.ranking');

/** Visit the oldest reachable rooms, favoring short routes among unseen rooms. A target persists until
 * actually observed; blocked routes and stuck targets get a bounded, per-room retry delay.
 * @param {Creep} creep @param {BotMemory} memory
 */
function run(creep,memory) {
  if (creep.spawning) return;
  const home=creep.memory.home || '', username=memory.intel[home] && memory.intel[home].owner || '';
  const current=memory.intel[creep.room.name];
  if (creep.room.name !== home && current && !intel.safe(current,username,false)) {
    creep.memory.task='SCOUT_RETREAT';
    movement.travel(creep,home,memory,true); return;
  }
  const blockedExits=creep.memory.scoutBlockedExits;
  if(blockedExits)for(const edge of Object.keys(blockedExits))
    if(blockedExits[edge]<=Game.time)delete blockedExits[edge];
  const campaign=memory.campaign;
  if(campaign?.recon&&campaign.home===home&&campaign.phase!=='recovery'&&
    Game.time-(memory.intel[campaign.recon]?.lastSeen||0)>3){
    const result=require('operations.corridor').search(creep.pos,new RoomPosition(25,25,campaign.recon),20,memory,home,campaign.recon,true,true);
    if(result?.path.length){creep.memory.task='CAMPAIGN_RECON';creep.moveByPath(result.path);return;}
  }
  // An idle scout on an exit transfers back even if selection is CPU deferred.
  const {x,y}=creep.pos;
  if (x===0 || x===49 || y===0 || y===49) {
    creep.memory.task='SCOUT_ENTER';
    const entered=movement.enterRoom(creep,memory);
    if(entered===ERR_NO_PATH && creep.memory.moveReason==='NO_COMPLETE_ROUTE' && current?.wallAccess){
      const side=x===0?7:x===49?3:y===0?1:5;
      const from=Game.map.describeExits(creep.room.name)?.[side];
      if(from)(creep.memory.scoutBlockedExits ??= {})[from+'/'+creep.room.name]=Game.time+500;
      delete creep.memory.targetRoom;
    }
    return;
  }
  if(memory.defense?.rooms[creep.room.name]?.reason==='VERIFYING_CLEARANCE'){
    creep.memory.task='VERIFY_MINE_CLEARANCE';return;
  }
  const blocked=creep.memory.scoutBlocked || (creep.memory.scoutBlocked={});
  for (const name of Object.keys(blocked)) if (blocked[name] <= Game.time) delete blocked[name];
  let target=creep.memory.targetRoom;
  const fresh=(/** @type {string} */ name)=>memory.intel[name] && Game.time-memory.intel[name].lastSeen<=250;
  if (target && (target===creep.room.name || fresh(target))) target=undefined;
  if (target && creep.memory.scoutSince!==undefined && Game.time-creep.memory.scoutSince > 300) {blocked[target]=Game.time+500;target=undefined;}
  if (target && !movement.route(creep.room.name,target,memory,home,true,blockedExits)) target=undefined;
  if (!target) {
    if (!require('core.runtime').optionalWorkAllowed()) {creep.memory.task='SCOUT_DEFERRED_CPU';return;}
    const here=territory.coordinates(creep.room.name);
    const distance=(/** @type {string} */ name) => {const p=territory.coordinates(name);return Math.abs(p.x-here.x)+Math.abs(p.y-here.y);};
    const record=memory.colonies[home];
    const ops=record ? ranking.operations(record) : [];
    const needsRemote=(record?.budget?.remoteTarget ?? 1)>ops.filter(op=>!op.retiring).length;
    const neighbors=new Set(Object.values(Game.map.describeExits(home)||{}));
    /** @type {Set<string>} */ const workSurveys=new Set();
    for (const colony of Object.values(memory.colonies)) {
      for (const room of colony.expansion?.resurvey || []) workSurveys.add(room);
      for (const op of ranking.operations(colony))
        if (!op.retiring && op.reason === 'STALE_INTEL') workSurveys.add(op.room);
    }
    const access=memory.passage?.goal;
    if(access?.kind==='access' && !Game.rooms[access.room])workSurveys.add(access.room);
    const claimSurveys=new Set(memory.claimRanking?.resurvey || []);
    const priority=(/** @type {string} */ name)=>{
      if(workSurveys.has(name) || (needsRemote && neighbors.has(name)))return 0;
      return claimSurveys.has(name) ? 1 : 2;
    };
    const candidates=territory.rooms(memory.block).filter(name => name !== creep.room.name && !blocked[name] && !fresh(name) &&
      intel.scoutDestination(memory.intel[name],username))
      .sort((a,b) => priority(a)-priority(b) || (memory.intel[a] ? memory.intel[a].lastSeen : -1000000) -
        (memory.intel[b] ? memory.intel[b].lastSeen : -1000000) || distance(a)-distance(b) || a.localeCompare(b));
    // Prefer nearby unseen rooms without doing 81 expensive tile searches.
    let bestLength=Infinity;
    for (const name of candidates.slice(0,12)) {
      if (target && memory.intel[name]) break;
      const route=movement.route(creep.room.name,name,memory,home,true,blockedExits);
      if (!route) {blocked[name]=Game.time+500;continue;}
      if (route.length < bestLength) {target=name;bestLength=route.length;}
      if (priority(name)<2 || memory.intel[name] || bestLength === 1) break;
    }
    creep.memory.targetRoom=target;
    if (target) creep.memory.scoutSince=Game.time;
    else delete creep.memory.scoutSince;
  }
  if (!target) {creep.memory.task='SCOUT_WAIT_ROUTE';return;}
  creep.memory.task=`SCOUT_${target}`;
  const result=movement.travel(creep,target,memory,true);
  const next=creep.memory.moveGoal?.roomName;
  if(result===ERR_NO_PATH && creep.memory.moveGoal?.tick===Game.time && creep.memory.moveReason==='NO_COMPLETE_ROUTE' && next &&
    (current?.wallAccess || memory.intel[next]?.wallAccess)){
    (creep.memory.scoutBlockedExits ??= {})[creep.room.name+'/'+next]=Game.time+500;
    delete creep.memory.targetRoom;
  }
}
module.exports={run};
