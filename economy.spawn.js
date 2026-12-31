'use strict';

const config = require('core.config');
const demand = require('economy.demand');
const production = require('economy.production');
const operations = require('operations.remote');
const defense = require('defense.dispatch');

/** Pure bootstrap body selection. The first two workers always use the 200-energy rescue body.
 * @param {number} energy @param {number} active @returns {BodyPartConstant[]}
 */
function bodyFor(energy, active) {
  const units = Math.min(active < 2 ? 1 : config.maxWorkerUnits, Math.floor(energy / 200));
  /** @type {BodyPartConstant[]} */
  const body = [];
  for (let i = 0; i < units; i++) body.push(WORK, CARRY, MOVE);
  return body;
}

/** One coordinator issues at most one spawn intent per room/tick.
 * Owns sequence and colony spawn status. Counts spawning and near-death workers explicitly.
 * @param {ColonySnapshot} colony @param {BotMemory} memory @param {ColonyRecord} record
 */
function run(colony, memory, record) {
  const plan = colony.demand = demand.plan(colony, record);
  const {generalists,viable,pending}=demand.localWorkforce(colony);
  const active = generalists.filter(c => !c.spawning);
  const desired = Math.max(2, Math.min(6, colony.sources.length * 2));
  let body = bodyFor(colony.room.energyAvailable, active.length);
  record.workers = colony.workers.filter(c => !c.spawning).length;
  record.desired = plan.specialized ? undefined : desired;
  record.staffing = plan.specialized ? {
    minerWork: colony.workers.filter(c => c.memory.role === 'miner').reduce((sum, c) => sum + demand.parts(c, WORK), 0),
    haulCarry: colony.workers.filter(c => c.memory.role === 'hauler').reduce((sum, c) => sum + demand.parts(c, CARRY), 0),
    workerWork: generalists.reduce((sum, c) => sum + demand.parts(c, WORK), 0),
    requiredMinerWork: plan.sources.reduce((sum, s) => sum + s.work, 0),
    requiredHaulCarry: plan.sources.reduce((sum, s) => sum + s.carry, 0),
    requiredWorkerWork: plan.workerWork, localWorkerWork:plan.localWorkerWork,
  } : undefined;
  record.spawnResult = undefined;
  const combat=defense.request(colony,memory);
  if (!colony.spawns.length) {
    if(combat)defense.reject(combat,memory,'NO_IDLE_SPAWN');
    record.reason = 'NO_SPAWN_SUPPORT_REQUIRED'; return;
  }
  /** @type {SpawnRequest | null} */
  let request = null;
  const evacuated=require('colony.snapshot').assigned(colony.room.name).some(c=>c.memory.evacuation?.room===colony.room.name);
  if(viable+pending>=2&&evacuated&&memory.defense?.rooms[colony.room.name]?.mode!=='clear'&&memory.defense?.rooms[colony.room.name]){
    record.scoutSuppressedSince??=Game.time;
    if(!combat){record.reason='DEFENSE_EVACUATION';return;}
    request=combat;body=request.body;
  } else if (plan.specialized && viable + pending >= 2) {
    const local=production.request(colony, plan);
    request=local&&(!combat||local.priority<=combat.priority||colony.controller.ticksToDowngrade<5000)?local:combat;
    if(!request || request.priority>4) request=require('colony.relief').request(colony,memory,record) || request;
    if(!request&&memory.claimMission?.home!==colony.room.name)request=require('operations.campaign').request(colony,memory);
    const support=require('expansion.bootstrap').request(colony,memory);
    if(support && (!request || request.priority>3))request=support;
    request=request||require('operations.pressure').request(colony,memory);
    request=request || require('expansion.mission').request(colony,memory) || require('operations.keeper').request(colony,memory);
    if(request)record.scoutSuppressedSince??=Game.time;
    else{
      delete record.scoutSuppressedSince;
      request=operations.request(colony,memory,record);
    }
    request=request||require('operations.salvage').request(colony,memory);
    request=request||require('operations.passage').request(colony,memory);
    request=request||require('industry.local').request(colony,record);
    if (!request) { record.reason = 'THROUGHPUT_READY'; return; }
    body = request.body;
  } else if (viable + pending >= 2 && combat) {request=combat;body=request.body;}
  else if (viable + pending >= desired) { record.reason = 'WORKFORCE_READY'; return; }
  if(combat&&request!==combat)defense.reject(combat,memory,request?.reason||'WORKFORCE_RECOVERY');
  const spawn = colony.spawns.find(s => !s.spawning&&s.isActive?.()!==false);
  if (!spawn || !body.length) {
    if(request===combat&&combat)defense.reject(combat,memory,!spawn?'NO_IDLE_SPAWN':'INSUFFICIENT_ENERGY');
    record.reason = !spawn?'SPAWN_BUSY':'WAITING_FOR_200_ENERGY'; return;
  }
  if(request?.role==='reliefCarrier' && request.targetRoom){
    const shuttle=require('colony.relief').reuse(colony,memory,request.targetRoom,body.filter(p=>p===CARRY).length);
    if(shuttle){
      if(record.staffing)record.staffing.haulCarry-=shuttle.getActiveBodyparts(CARRY);
      record.workers--;
      record.reason='REUSED_RELIEF_CARRIER';
      return;
    }
  }
  const cost = body.reduce((sum, part) => sum + BODYPART_COST[part], 0);
  if (cost > colony.room.energyAvailable) {
    if(request===combat&&combat)defense.reject(combat,memory,'INSUFFICIENT_ENERGY');
    record.reason = `WAITING_FOR_${cost}_ENERGY_${request && request.role}`; return;
  }
  const role = request ? request.role : 'bootstrap';
  const name = `${role === 'bootstrap' ? 'worker' : role}-${colony.room.name}-${Game.time}-${memory.sequence++}`;
  const mission=memory.claimMission;
  const result = spawn.spawnCreep(body, name, {
    memory: { role, ...(['pioneer','supply'].includes(role)?{missionId:mission?.id}:{}), home: colony.room.name, working: false, ...(request?.defenseRoom ? {defenseRoom:request.defenseRoom} : {}), ...(request && request.targetRoom ? {targetRoom:request.targetRoom,...(role==='scout' ? {scoutSince:Game.time} : {})} : {}), ...(request && request.sourceId ? { sourceId: request.sourceId } : {}) },
  });
  if(result===OK){
    if(role==='scout')require('operations.survey').accepted(memory,name,colony.room.name,request?.targetRoom);
    const job=record.industry?.haul,draw=request?.industryDraw || 0;
    if(job && draw){
      job.amount=Math.max(0,job.amount-draw);
      if(job.targetEnergy!==undefined)job.targetEnergy-=draw;
      const stage=record.industry?.staging;
      if(stage)stage.energy=Math.max(0,stage.energy-draw);
      if(!job.amount && record.industry)delete record.industry.haul;
    }
    require('economy.investment').spendPool(record,colony.room,cost,
      draw>0 || !!request?.sourceId && ['remoteMiner','remoteHauler','reserver'].includes(role));
  }
  if(result===OK && (role==='reliefWorker' || role==='reliefCarrier') && request?.targetRoom){
    memory.colonies[request.targetRoom].relief={worker:name,sponsor:colony.room.name,readyAt:Game.time+body.length*CREEP_SPAWN_TIME};
  }
  if(result===OK&&role==='passageWorker'&&memory.passage){memory.passage.worker=name;memory.passage.spent+=cost;}
  if(result===OK&&request?.role.startsWith('pressure')&&memory.campaign?.pressure){
    const c=memory.campaign,p=c.pressure;
    if(p){p.roster[name]={role,expires:Game.time+body.length*3+(role==='pressureClaimer'?CREEP_CLAIM_LIFE_TIME:CREEP_LIFE_TIME)};
      p.spent+=cost;c.spent+=cost;record.campaignReserve=Math.max(0,(record.campaignReserve||0)-cost);}
  }
  if(result===OK&&role.startsWith('keeper')&&memory.keeper)require('operations.keeper').spawned(memory.keeper,role,name,cost);
  if(request?.role==='defender'){
    if(result===OK)defense.spawned(request,name,memory);
    else defense.reject(request,memory,'SPAWN_ERROR_'+result);
  }
  if (result === OK && request && request.targetRoom && record.expansion && record.expansion.remote) {
    const state=record.expansion;
    const op=(state.remotes || (state.remote ? [state.remote] : [])).find(o=>o.room===request.targetRoom && o.sourceId===request.sourceId);
    if(op && ['remoteMiner','remoteHauler','reserver'].includes(role)){
      op.spawnEnergy += cost;
      require('economy.investment').spawned(record,op,request,name,cost);
    }
  }
  if(result===OK && request?.role==='claimer' && mission){
    mission.claimer=name;mission.phase='travel';mission.remaining-=cost;
    mission.spawnTicks-=body.length*CREEP_SPAWN_TIME;record.claimReserve=mission.remaining;
  }
  if(result===OK && mission && ['pioneer','supply'].includes(role)){
    const ticks=body.length*CREEP_SPAWN_TIME;
    if(mission.spawnTicks<ticks){
      mission.provisioned+=cost;mission.remaining+=cost;mission.spawnTicks=ticks;
    }
    mission.remaining-=cost;mission.spawnTicks-=ticks;record.claimReserve=mission.remaining;
  }
  if(result===OK&&['campaignSkirmisher','campaignSapper'].includes(role)&&memory.campaign){
    memory.campaign.members.push(name);memory.campaign.spent+=cost;
    record.campaignReserve=memory.campaign.budget-memory.campaign.spent;
  }
  if(result===OK&&role==='salvageHauler'&&memory.campaign?.salvage){
    const c=memory.campaign,s=c.salvage;
    if(s){s.actors[name]={previous:0};s.cost+=cost;c.spent+=cost;record.campaignReserve=Math.max(0,(record.campaignReserve||0)-cost);}
  }
  const child=mission?.child;
  if(result===OK && child && mission?.target===colony.room.name){
    const starter=child.starter && Game.creeps[child.starter];
    if(role==='miner' && child.starter && (!starter || (starter.ticksToLive||0)<150) && child.localBank>=cost){
      child.replacement=name;child.replacementCost=cost;child.replacementBank=child.localBank;
    }
    child.localBank=Math.max(0,child.localBank-cost);
  }
  record.spawnResult = result;
  record.reason = result === OK ? (request ? `SPAWNING_${request.role.toUpperCase()}_${request.reason}` :
    (active.length < 2 ? 'SPAWNING_RECOVERY_WORKER' : 'SPAWNING_WORKER')) : `SPAWN_FAILED_${result}`;
}

module.exports = { bodyFor, run };
