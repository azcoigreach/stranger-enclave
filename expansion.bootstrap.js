'use strict';
const routes=require('territory.routes');
const mission=require('expansion.mission');
const movement=require('movement.remote');
const freight=require('movement.transport');
const intel=require('territory.intel');
/** @param {ColonyRecord | undefined} record */
function developmentReserve(record){
  if(!record)return 0;
  return (record.growth?.extra || 0)+(record.forwardReserve || 0)+(record.campaignReserve || 0)+require('economy.growth').bridgeReserve(record);
}

/** @param {BotMemory} memory */
function update(memory){
  const m=memory.claimMission;if(m?.phase!=='support'||!routes.destination(m.target,memory))return;
  const room=Game.rooms[m.target],home=Game.rooms[m.home],controller=room?.controller;
  if(!controller?.my)return;
  const record=memory.colonies[m.target];
  const stage=m.child || (m.child={delivered:0,localBank:0,localHarvest:0,measured:-1,lastProgress:Game.time});
  const storage=home?.storage;
  stage.sponsorEnergy=storage?.store.energy||0;
  const spawns=Object.values(Game.spawns).filter(s=>s.room.name===m.target);
  const sites=room.find(FIND_MY_CONSTRUCTION_SITES).filter(s=>s.structureType===STRUCTURE_SPAWN);
  const participants=Object.values(Game.creeps).filter(c=>c.memory.missionId===m.id);
  const pioneers=participants.filter(c=>c.memory.role==='pioneer' && c.room.name===m.target);
  const account=memory.colonies[m.home];const floor=mission.sponsorFloor(home, !spawns.length)+developmentReserve(account);
  const safe=home?.controller?.my && !home.find(FIND_HOSTILE_CREEPS).length && intel.safe(memory.intel[m.target],home.controller.owner?.username||'') &&
    require('expansion.ranking').distances(memory,m.home,home.controller.owner?.username||'').has(m.target);
  stage.reason=!safe?'SUPPLY_ROUTE_BLOCKED':stage.sponsorEnergy<floor?'SPONSOR_RESERVE_LOW':!spawns.length?'BUILD_FIRST_SPAWN':'VERIFY_LOCAL_REPLACEMENT';
  if(stage.measured!==Game.time){
    for(const e of room.getEventLog()){
      if(e.event===EVENT_HARVEST && stage.miners?.includes(e.objectId))stage.localHarvest+=e.data.amount;
      if(e.event===EVENT_TRANSFER && e.data.resourceType===RESOURCE_ENERGY){
        if(stage.haulers?.includes(e.objectId) && (spawns.some(s=>s.id===e.data.targetId) ||
          room.find(FIND_STRUCTURES).some(s=>s.structureType===STRUCTURE_EXTENSION && s.my && s.id===e.data.targetId)))stage.localBank+=e.data.amount;
        if(stage.carriers?.includes(e.objectId))stage.delivered+=e.data.amount;
      }
      if(e.event===EVENT_UPGRADE_CONTROLLER)stage.upkeep=Game.time; // one owned controller in this room
    }
    stage.measured=Game.time;
  }
  stage.miners=Object.values(Game.creeps).filter(c=>c.memory.home===m.target&&c.memory.role==='miner').map(c=>c.id);
  stage.haulers=Object.values(Game.creeps).filter(c=>c.memory.home===m.target&&c.memory.role==='hauler').map(c=>c.id);
  stage.carriers=participants.filter(c=>c.memory.role==='supply').map(c=>c.id);
  if(!spawns.length){
    for(const op of account?.expansion?.remotes||[])if(op.room===m.target)op.retiring=true;
    if(sites.length){if(sites[0].progress!==stage.progress)stage.lastProgress=Game.time;stage.progress=sites[0].progress;}
    else if(safe){
      const site=memory.intel[m.target]?.claimSurvey?.site;
      if(site){
        stage.siteResult=room.createConstructionSite(site.x,site.y,STRUCTURE_SPAWN);
        if(stage.siteResult===ERR_INVALID_TARGET){
          const info=memory.intel[m.target];
          info.claimSurvey={tick:Game.time,site:require('expansion.ranking').survey(room,info,true)};
        }
      }
    }
    if(Game.time-stage.lastProgress>300 && safe)stage.reason='STALLED_CONSTRUCTION';
    return;
  }
  // Bring existing support into the ordinary colony. Imported cargo is delivered
  // to pioneers before a carrier can become a local source hauler.
  const source=room.find(FIND_SOURCES).sort((a,b)=>a.pos.getRangeTo(spawns[0])-b.pos.getRangeTo(spawns[0])||a.id.localeCompare(b.id))[0];
  if(!source)return;
  for(const c of pioneers.sort((a,b)=>a.name.localeCompare(b.name))){
    const role=stage.starter?'bootstrap':'miner';
    c.memory.home=m.target;c.memory.role=role;c.memory.sourceId=source.id;
    if(role==='miner')stage.starter=c.name;
  }
  for(const c of participants.filter(c=>c.memory.role==='supply'&&c.room.name===m.target)){
    if(c.store.energy)continue;
    c.memory.home=m.target;c.memory.role='hauler';c.memory.sourceId=source.id;
  }
  const replacement=stage.replacement && Game.creeps[stage.replacement];
  if(replacement&&!replacement.spawning && stage.upkeep && Game.time-stage.upkeep<300 && stage.localHarvest>0 &&
    stage.haulers.length && controller.ticksToDowngrade>2000 && stage.sponsorEnergy>=floor && record){
    record.independence={tick:Game.time,replacement:replacement.name,cost:stage.replacementCost||0,harvested:stage.localHarvest,
      hauled:stage.replacementBank||0,sponsorEnergy:stage.sponsorEnergy,sponsorFloor:floor,controllerTicks:controller.ticksToDowngrade,imports:stage.delivered};
    if(account)account.claimReserve=0;delete memory.claimMission;delete memory.claimDecision;delete memory.claimRanking;
  }
}
/** @param {Creep} c @param {{pos:RoomPosition}} target @param {number} range @param {number} result @param {BotMemory} memory */
function act(c,target,range,result,memory){if(result===ERR_NOT_IN_RANGE)movement.approach(c,target.pos,range,memory);}
/** @param {ColonySnapshot} colony @param {BotMemory} memory @returns {SpawnRequest|null} */
function request(colony,memory){
  const m=memory.claimMission;
  if(!m||!routes.destination(m.target,memory)||m.phase!=='support'||m.home!==colony.room.name||!m.child || ['SPONSOR_RESERVE_LOW','SUPPLY_ROUTE_BLOCKED'].includes(m.child.reason||''))return null;
  if(Object.values(Game.spawns).some(s=>s.room.name===m.target))return null;
  const crew=Object.values(Game.creeps).filter(c=>c.memory.missionId===m.id);
  const pioneers=crew.filter(c=>c.memory.role==='pioneer');
  const role=!pioneers.length?'pioneer':!crew.some(c=>c.memory.role==='supply')?'supply':pioneers.length<2?'pioneer':null;
  if(!role)return null;
  const body=role==='pioneer'?[WORK,WORK,WORK,CARRY,CARRY,CARRY,MOVE,MOVE,MOVE]:Array.from({length:6},()=>[CARRY,MOVE]).flat();
  const extraWave=m.spawnTicks<body.length*CREEP_SPAWN_TIME;
  const floor=mission.sponsorFloor(colony.room,false)+developmentReserve(memory.colonies[m.home]);
  const load=Object.values(Game.creeps).filter(c=>c.memory.home===m.home).reduce((n,c)=>n+c.body.length*CREEP_SPAWN_TIME,0);
  if(extraWave && (m.remaining+600+floor>(colony.room.storage?.store.energy||0) ||
    load+body.length*CREEP_SPAWN_TIME>colony.spawns.length*CREEP_LIFE_TIME*require('core.config').maxSpawnUtilization)){
    m.child.reason='SUPPORT_WAVE_UNFUNDED';return null;
  }
  if(!extraWave && m.remaining<600)return null;
  return {role,body,targetRoom:m.target,priority:5,reason:'CHILD_SUPPORT'};
}
/** @param {Creep} c @param {BotMemory} memory @param {Map<string,number>} reservations */
function run(c,memory,reservations=new Map()){
  if(c.spawning)return;
  const supply=c.memory.role==='supply',m=memory.claimMission;
  const recall=()=>{
    if(!supply||!freight.recover(c,memory,reservations))movement.recall(c,memory);
  };
  if(supply&&freight.enterHub(c,memory))return;
  if(supply&&c.memory.recoveryHub&&freight.recover(c,memory,reservations))return;
  if(!m||c.memory.missionId!==m.id||!routes.destination(m.target,memory)){recall();return;}
  const stage=m.child,room=Game.rooms[m.target],home=Game.rooms[m.home];
  if(!stage||!room?.controller?.my||!home?.controller?.my||!home.storage){if(supply)recall();return;}
  const landing=memory.intel[m.target]?.claimSurvey?.site;
  const target=landing?new RoomPosition(landing.x,landing.y,m.target):room.controller.pos;
  const cargo=c.store.energy;
  if(stage.reason==='SUPPLY_ROUTE_BLOCKED'){if(c.room.name!==m.target||supply)recall();return;}
  if(c.memory.role==='supply' && !cargo){
    if(Object.values(Game.spawns).some(s=>s.room.name===m.target)){
      if(c.room.name!==m.target)mission.travel(c,memory,m.target);
      return;
    }
    if(c.room.name!==m.home){mission.travel(c,memory,m.home);return;}
    if(stage.reason==='SPONSOR_RESERVE_LOW')return;
    const amount=Math.min(m.remaining,c.store.getFreeCapacity(RESOURCE_ENERGY),Math.max(0,home.storage.store.energy-mission.sponsorFloor(home)-developmentReserve(memory.colonies[m.home])));
    if(amount<=0||!freight.dispatch(c,memory,home.storage.pos,target,amount))return;
    const result=c.withdraw(home.storage,RESOURCE_ENERGY,amount);
    if(result===OK){m.remaining-=amount;memory.colonies[m.home].claimReserve=m.remaining;}
    act(c,home.storage,1,result,memory);return;
  }
  if(c.room.name!==m.target){
    if(!supply){mission.travel(c,memory,m.target);return;}
    if(!freight.proceed(c,memory,home.storage.pos,target)||
       movement.travel(c,m.target,memory,false,target)===ERR_NO_PATH)recall();
    return;
  }
  if(c.memory.role==='supply'){
    if(!freight.canDeliver(c,memory,home.storage.pos)){recall();return;}
    const p=Object.values(Game.creeps).filter(w=>w.room===room&&w.memory.missionId===m.id&&w.memory.role==='pioneer'&&w.store.getFreeCapacity(RESOURCE_ENERGY)>0).sort((a,b)=>a.store.energy-b.store.energy)[0];
    const recipient=p||Object.values(Game.creeps).find(w=>w.room===room && w.memory.home===m.target &&
      w.memory.role==='bootstrap' && w.store.getFreeCapacity(RESOURCE_ENERGY)>0);
    if(recipient)act(c,recipient,1,c.transfer(recipient,RESOURCE_ENERGY),memory);
    return;
  }
  if(!cargo)c.memory.working=false;
  if(c.store.getFreeCapacity(RESOURCE_ENERGY)===0)c.memory.working=true;
  if(!c.memory.working){
    const source=room.find(FIND_SOURCES).filter(s=>s.energy).sort((a,b)=>c.pos.getRangeTo(a)-c.pos.getRangeTo(b))[0];
    if(source)act(c,source,1,c.harvest(source),memory);return;
  }
  const first=Object.values(Game.creeps).filter(w=>w.room===room&&w.memory.role==='pioneer').sort((a,b)=>a.name.localeCompare(b.name))[0];
  if((!stage.upkeep||Game.time-stage.upkeep>700||room.controller.ticksToDowngrade<3000) && first===c){
    act(c,room.controller,3,c.upgradeController(room.controller),memory);return;
  }
  const site=room.find(FIND_MY_CONSTRUCTION_SITES).find(s=>s.structureType===STRUCTURE_SPAWN);
  if(site)act(c,site,3,c.build(site),memory);
}
/** Estimated continuing import need for local replacement and observed controller work.
 * @param {ColonySnapshot} colony @param {ColonyRecord} record */
function supportNeeds(colony,record){
  const handoff=record.independence,window=record.economy?.lastWindow;
  if(!handoff || !window?.ticks)return;
  const replacement=require('economy.growth').replacementRate(colony);
  handoff.importNeedPerTick=Math.max(0,replacement+(window.upgradeEnergy-window.harvested)/window.ticks);
}
module.exports={update,request,run,supportNeeds};
