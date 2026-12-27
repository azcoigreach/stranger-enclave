'use strict';
const config=require('core.config');
const routes=require('territory.routes');
const ranking=require('expansion.ranking');
const movement=require('movement.remote');
const runtime=require('core.runtime');
const growth=require('economy.growth');
const CLAIM_COST=650;
const SUPPORT=2*(2*600+600); // two generations of two pioneers and one transporter
const SPAWN_TICKS=(2+2*(2*9+12))*CREEP_SPAWN_TIME;
function provision(){return CLAIM_COST+SUPPORT+CONSTRUCTION_COST[STRUCTURE_SPAWN]+550;}

// At RCL 5 the 50k reserve includes the complete first-spawn support package.
/** @param {Room | undefined} room @param {boolean} [useProvision] */
function sponsorFloor(room,useProvision=true){
  const level=room?.controller?.level||0;
  const defense=config.defenseReserveFloor[level]||0;
  return Math.max(config.reserveFloor,(room?.energyCapacityAvailable||0)*10,level===5 && useProvision ? defense-provision() : defense);
}

/** A continuing claim precedes junior capital. Storage pickups and unpaid spawn
 * energy are already owed in both the sponsor and the displaced mining colony.
 * @param {ColonyRecord} record @param {Room|undefined} room @param {boolean} continuing */
function collateral(record,room,continuing){
  const funding=require('economy.funding');
  const capital=continuing ? 0 : (record.investment?.remaining || 0)+(record.replacementReserve || 0);
  return Math.max(record.growth?.extra || 0,funding.project(record))+(record.forwardReserve || 0)+
    (record.spawnRefill?.amount || 0)+funding.queuedEnergy(record,room)+capital;
}
/** @param {BotMemory} memory @param {string} home @param {string} target */
function assess(memory,home,target){
  /** @type {Record<string,number>} */ const bridges={};
  const room=Game.rooms[home],storage=room?.storage,record=memory.colonies[home];
  const floor=sponsorFloor(room);
  const m=memory.claimMission,remaining=m?.home===home && m.target===target ? m.remaining : provision();
  const existing=record && record.incomeBridge;
  const prior=existing && existing.mission!==m?.id ? growth.bridgeReserve(record) : 0;
  const operatingGap=Math.ceil(Math.max(0,record ? -growth.uncommittedIncome(record) : 0)*CREEP_LIFE_TIME);
  const funding=require('economy.funding');
  const continuing=m?.home===home && m.target===target;
  const required=floor+(record ? collateral(record,room,continuing) : 0)+prior+operatingGap;
  let shortfall=Math.max(0,required+(record?.campaignReserve||0)+remaining-(storage?.store.getUsedCapacity(RESOURCE_ENERGY)||0));
  const result=(/** @type {string} */ reason)=>({reason,shortfall,bridges});
  if(!routes.destination(target,memory)||!routes.destination(home,memory))return result('ROUTE_OR_SURVEY');
  if(!room?.controller?.my || !storage?.my || !storage.isActive())return result('NEED_STORAGE');
  if(room.find(FIND_HOSTILE_CREEPS).length)return result('SPONSOR_ATTACK');
  if(existing?.until!==undefined && existing.mission!==m?.id)return result('REBUILD_FRONTIER_INCOME');
  if(!room.find(FIND_STRUCTURES).some(s=>s.structureType===STRUCTURE_TOWER&&s.my&&s.isActive()&&s.store.energy>=500))return result('TOWER_READINESS');
  if(!record?.staffing?.minerWork||!record.staffing.haulCarry)return result('LOCAL_WORKFORCE');
  const spawns=Object.values(Game.spawns).filter(s=>s.room.name===home);
  const load=Object.values(Game.creeps).filter(c=>c.memory.home===home).reduce((n,c)=>n+c.body.length*CREEP_SPAWN_TIME,0);
  if(!spawns.length||room.energyCapacityAvailable<CLAIM_COST||SPAWN_TICKS+load>spawns.length*CREEP_LIFE_TIME*config.maxSpawnUtilization)return result('SPAWN_CAPACITY');
  if(!runtime.optionalWorkAllowed())return result('CPU');
  const info=memory.intel[target],user=room.controller.owner?.username||'';
  if(!info?.claimSurvey?.site || !info.controller || Game.time-info.claimSurvey.tick>500 ||
    !ranking.distances(memory,home,user).has(target))return result('ROUTE_OR_SURVEY');
  const dest=new RoomPosition(info.controller.x,info.controller.y,target);
  const reachable=spawns.some(spawn=>!PathFinder.search(spawn.pos,{pos:dest,range:1},{maxOps:12000,roomCallback:name=>{
    if(!routes.transit(name,memory)||!require('territory.intel').safe(memory.intel[name],user))return false;
    const matrix=new PathFinder.CostMatrix(),visible=Game.rooms[name];
    if(visible)for(const obj of visible.find(FIND_STRUCTURES)){
      if(obj.structureType!==STRUCTURE_ROAD && obj.structureType!==STRUCTURE_CONTAINER &&
        !(obj.structureType===STRUCTURE_RAMPART && obj.my))matrix.set(obj.pos.x,obj.pos.y,255);
    }
    return routes.borders(matrix,name,next=>routes.transit(next,memory));
  }}).incomplete);
  if(!reachable){
    if(!shortfall)require('operations.passage').propose(memory,{home,room:target,x:dest.x,y:dest.y,range:1,kind:'claim',id:'controller/'+target});
    return result('ROUTE_OR_SURVEY');
  }
  if(shortfall)return result('RESERVE_SHORTFALL');
  for(const [name,origin] of Object.entries(memory.colonies)){
    const bank=Game.rooms[name]?.storage;
    if(!Game.rooms[name]?.controller?.my)continue;
    const lost=growth.displaced(origin,target);
    if(lost<=0)continue;
    if(!origin.growth)return result('WAIT_REMOTE_INCOME_WINDOW');
    const projectedGap=Math.ceil(Math.max(0,lost-growth.uncommittedIncome(origin))*CREEP_LIFE_TIME);
    const amount=Math.max(0,projectedGap-(name===home ? operatingGap : 0));
    if(!amount)continue;
    if(origin.incomeBridge && origin.incomeBridge.mission!==m?.id)return result('REMOTE_INCOME_BRIDGE');
    const protection=name===home ? required+(record.campaignReserve || 0)+remaining :
      funding.floor(origin)+collateral(origin,Game.rooms[name],continuing);
    shortfall=Math.max(0,protection+amount-(bank?.store.energy || 0));
    if(shortfall)return result('REMOTE_INCOME_BRIDGE');
    bridges[name]=amount;
  }
  return result('FUNDED');
}
/** @param {BotMemory} memory @param {string} reason */
function release(memory,reason){
  const m=memory.claimMission;if(!m)return;
  for(const origin of Object.values(memory.colonies))
    if(origin.incomeBridge?.mission===m.id && origin.incomeBridge.until===undefined)delete origin.incomeBridge;
  if(memory.colonies[m.home])memory.colonies[m.home].claimReserve=0;
  memory.claimDecision={home:m.home,target:m.target,reason,shortfall:0,owned:Object.values(Game.rooms).filter(r=>r.controller?.my).length,retryCondition:reason==='ENGINE_GCL'?'GCL_OR_OWNED_COUNT_CHANGE':'REASSESS_AFTER_COOLDOWN',retry:Game.time+100,gcl:Game.gcl.level};
  delete memory.claimMission;
}
/** @param {BotMemory} memory */
function update(memory){
  if(!Game.gcl)return;
  const owned=Object.values(Game.rooms).filter(r=>r.controller?.my).length;
  const m=memory.claimMission;
  if(m){
    if(!routes.destination(m.target,memory)){release(memory,'ROUTE_OR_SURVEY');return;}
    if(Game.rooms[m.target]?.controller?.my){
      for(const origin of Object.values(memory.colonies))
        if(origin.incomeBridge?.mission===m.id)origin.incomeBridge.until ??= Game.time+CREEP_LIFE_TIME;
      m.phase='support';return;
    }
    if(m.phase==='support'){release(memory,'OWNERSHIP_LOST');return;}
    if(owned>=Game.gcl.level){release(memory,'NO_GCL');return;}
    const check=assess(memory,m.home,m.target);
    if(check.reason==='CPU')return;
    if(check.reason==='FUNDED')for(const [name,amount] of Object.entries(check.bridges))
      memory.colonies[name].incomeBridge={mission:m.id,amount};
    if(check.reason!=='FUNDED'||Game.time-m.started>CREEP_CLAIM_LIFE_TIME || m.claimer&&!Game.creeps[m.claimer]&&!Object.values(Game.spawns).some(s=>s.spawning?.name===m.claimer)){
      release(memory,check.reason==='FUNDED'?'CLAIMER_EXPIRED':check.reason);return;
    }
    return;
  }
  if(owned>=Game.gcl.level || !runtime.optionalWorkAllowed())return;
  const prev=memory.claimDecision;
  if(prev?.gcl===Game.gcl.level && (prev.reason==='ENGINE_GCL' ? prev.owned===owned : prev.retry>Game.time))return;
  const homes=Object.keys(memory.colonies).filter(n=>Game.rooms[n]?.controller?.my);
  const distances=new Map(homes.map(name=>[name,ranking.distances(memory,name,Game.rooms[name].controller?.owner?.username || '')]));
  for(const row of memory.claimRanking?.rooms||[]){
    if(row.status!=='eligible'||memory.intel[row.name]?.owner)continue;
    homes.sort((a,b)=>(distances.get(a)?.get(row.name) ?? Infinity)-(distances.get(b)?.get(row.name) ?? Infinity) || a.localeCompare(b));
    for(const home of homes){
      const check=assess(memory,home,row.name);
      memory.claimDecision={home,target:row.name,...check,retry:Game.time+require('core.config').intervals.claimRetry,gcl:Game.gcl.level};
      if(check.reason!=='FUNDED')continue;
      memory.claimMission={id:home+'/'+row.name+'/'+Game.time,home,target:row.name,phase:'funded',started:Game.time,remaining:provision(),provisioned:provision(),spawnTicks:SPAWN_TICKS};
      for(const [name,amount] of Object.entries(check.bridges))
        memory.colonies[name].incomeBridge={mission:memory.claimMission.id,amount};
      memory.colonies[home].claimReserve=provision();return;
    }
  }
}
/** @param {ColonySnapshot} colony @param {BotMemory} memory @returns {SpawnRequest|null} */
function request(colony,memory){
  const m=memory.claimMission;
  if(!m||m.home!==colony.room.name||m.phase!=='funded'||m.claimer||assess(memory,m.home,m.target).reason!=='FUNDED')return null;
  return {role:'claimer',targetRoom:m.target,body:[CLAIM,MOVE],priority:5,reason:'FUNDED_CLAIM'};
}
/** @param {Creep} c @param {BotMemory} memory @param {string} target */
function travel(c,memory,target){
  return movement.travel(c,target,memory);
}
/** @param {Creep} creep @param {BotMemory} memory */
function run(creep,memory){
  const m=memory.claimMission;
  if(creep.spawning)return;
  if(!m||creep.name!==m.claimer||m.phase==='support'||Game.rooms[m.target]?.controller?.my||!routes.destination(m.target,memory)){
    movement.recall(creep,memory);return;
  }
  if(assess(memory,m.home,m.target).reason!=='FUNDED')return;
  if(creep.room.name!==m.target){travel(creep,memory,m.target);return;}
  const controller=creep.room.controller;
  if(!controller||controller.owner||controller.reservation&&controller.reservation.username!==creep.owner.username)return;
  if(!creep.pos.inRangeTo(controller,1)){movement.approach(creep,controller.pos,1,memory);return;}
  const result=creep.claimController(controller);
  if(result===ERR_GCL_NOT_ENOUGH)release(memory,'ENGINE_GCL');
  else if(result===OK)m.phase='awaiting ownership';
}
/** Submit an observed neutral target to the same ranking and funding queues as any other room.
 * @param {BotMemory} memory @param {string} target */
function considerNeutral(memory,target){
  ranking.update(memory);
  const status=memory.claimRanking?.rooms.find(row=>row.name===target)?.status;
  update(memory);
  const full=Object.values(Game.rooms).filter(room=>room.controller?.my).length>=Game.gcl.level;
  const funding=full?'GCL_FULL':memory.claimMission?.target===target?'FUNDED':
    memory.claimMission?'SPONSOR_COMMITTED':memory.claimDecision?.reason||status;
  return {ranking:status,funding};
}
module.exports={considerNeutral,update,request,run,assess,release,travel,provision,sponsorFloor};
