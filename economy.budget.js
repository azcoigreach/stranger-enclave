'use strict';
const config=require('core.config');
const funding=require('economy.funding');
const policy=require('defense.policy');
const cpu=require('core.cpu');
/** @type {(name:string,key:string,fn:()=>{missing:number,repair:number,upkeep:number},change:string)=>ReturnType<typeof geometry>} */
const assessment=cpu.derived('assessment');
/** @type {(name:string,key:string,fn:()=>number[],change:string)=>number[]} */
const profitability=cpu.derived('profitability');

/** Only the static part of the bill. Sites in progress, damage, emergency
 * repairs, liquid stocks and funding commitments are priced on every tick.
 * @param {ColonySnapshot} colony @param {BuildingPosition[]} planned
 * @param {AnyStructure[]} barriers @param {number} hits */
function geometry(colony,planned,barriers,hits){
  const built=new Set(barriers.map(s=>s.structureType+'/'+s.pos.x+'/'+s.pos.y));
  const gates=new Set(colony.structures.filter(s=>s.structureType===STRUCTURE_RAMPART && s.my).map(s=>s.pos.y*50+s.pos.x));
  let missing=0,repair=0;
  for(const p of planned){
    const rampart=p.type===STRUCTURE_RAMPART;
    if(rampart)gates.add(p.y*50+p.x);
    if(built.has(p.type+'/'+p.x+'/'+p.y))continue;
    repair+=Math.min(hits,rampart ? RAMPART_HITS_MAX[colony.controller.level]||0 : WALL_HITS_MAX)*REPAIR_COST;
    if(!colony.sites.some(s=>s.structureType===p.type&&s.pos.x===p.x&&s.pos.y===p.y))missing++;
  }
  return {missing,repair,upkeep:gates.size*RAMPART_DECAY_AMOUNT/RAMPART_DECAY_TIME*REPAIR_COST};
}
/** @param {Pick<RemoteOperation,"travel"|"carry"|"reserve"|"reservationShare">} op */
function costBreakdown(op){
  // Travel reduces the productive lifetime available to repay each replacement.
  const life = Math.max(1, CREEP_LIFE_TIME - op.travel);
  const claimLife = Math.max(1, CREEP_CLAIM_LIFE_TIME - op.travel);
  const share = op.reserve === false ? 0 : op.reservationShare ?? 1;
  return {
    mining: 750 / life,
    hauling: op.carry * 100 / life,
    reservation: share * 1300 / claimLife,
    // Drop mining uses no maintained structures. Guarded routes are ineligible.
    infrastructure: 0, guard: 0,
  };
}
/** @param {RemoteOperation} op */
function remoteCosts(op){
  return Object.values(costBreakdown(op)).reduce((sum,cost)=>sum+cost,0);
}
/** @param {RemoteOperation} op */
function remoteNet(op){
  const expected = op.grossIncome ?? 10;
  const gross = op.deliverySample && op.deliverySample.rate >= 0 ? op.deliverySample.rate : expected;
  return gross - remoteCosts(op);
}
/** Conservative fraction of one spawn needed for a remote's replacements.
 * @param {RemoteOperation} op */
function remoteSpawnLoad(op){return (10+op.carry*2)*CREEP_SPAWN_TIME/Math.max(300,CREEP_LIFE_TIME-op.travel)+
  (op.reserve===false ? 0 : (op.reservationShare ?? 1)*4*CREEP_SPAWN_TIME/Math.max(100,CREEP_CLAIM_LIFE_TIME-op.travel));}
/** @param {ColonySnapshot} colony @param {ColonyRecord} record */
function update(colony,record){
  const storage=colony.room.storage,level=colony.controller.level;
  if(!storage || !storage.my || level<config.defenseMinimumLevel)return;
  const stored=storage.store.getUsedCapacity(RESOURCE_ENERGY),old=record.budget;
  const baseFloor=Math.max(config.reserveFloor,colony.room.energyCapacityAvailable*10,config.defenseReserveFloor[level]||0);
  const reserveFloor=baseFloor+(record.claimReserve||0)+(record.campaignReserve||0);
  const fortificationHits=policy.target(level,record);
  const barriers=colony.structures.filter(s=>(s.structureType===STRUCTURE_WALL || s.structureType===STRUCTURE_RAMPART && s.my) && policy.goal(colony,record,s)>0);
  const planned=policy.plan(record)?.tiles || [];
  const name=colony.room.name;
  // Compare positions, not just counts. A replacement can move a gate.
  let key=level+'/'+fortificationHits;
  for(const p of planned)key+='p'+p.type+'/'+(50*p.y+p.x);
  for(const s of barriers)key+='b'+s.structureType+'/'+(50*s.pos.y+s.pos.x);
  for(const s of colony.sites)key+='s'+s.structureType+'/'+(50*s.pos.y+s.pos.x);
  for(const s of colony.structures)if(s.structureType===STRUCTURE_RAMPART && s.my)key+='r'+(50*s.pos.y+s.pos.x);
  const projected=assessment(name,key,()=>geometry(colony,planned,barriers,fortificationHits),'PERIMETER_OR_SITE');
  const fortificationEnergy=barriers.reduce((sum,s)=>sum+Math.max(0,policy.goal(colony,record,s)-s.hits)*REPAIR_COST,0)+projected.repair;
  const constructionEnergy=colony.sites.reduce((sum,s)=>sum+Math.max(0,s.progressTotal-s.progress),0)+projected.missing;
  const industryBacklog=colony.sites.reduce((sum,s)=>sum+
    (funding.industryTypes.some(type=>type===s.structureType) ? Math.max(0,s.progressTotal-s.progress) : 0),0);
  const rampartUpkeep=projected.upkeep;
  // Long-term wall HP is not a demand to fill storage with the entire repair bill.
  const reserveTarget=Math.max(config.defenseReserveTarget[level]||config.reserveTarget,2*reserveFloor)+Math.min(50000,constructionEnergy);
  if(!record.recoverySample || Game.time-record.recoverySample.tick>=config.intervals.recovery && cpu.slot('recovery',name)){
    const rates=cpu.track('recovery:'+name,()=>funding.observe(Memory.enclave?.observation,name,record.recoverySample),
      record.recoverySample?undefined:'INITIAL',cpu.next('recovery',name,Game.time+config.intervals.recovery));
    record.recoverySample={tick:Game.time,rates};
  }
  const project=Math.max(industryBacklog,funding.project(record));
  const obligations=(record.investment?.remaining || 0)+(record.replacementReserve || 0)+(record.spawnRefill?.amount || 0)+funding.bridge(record)+
    Math.max(0,project-Math.min(50000,constructionEnergy))+(record.forwardReserve || 0);
  const recoveryForecast=funding.forecast(record.recoverySample.rates,stored,reserveTarget,obligations,record.exportDemand || 0);
  const reserveRecovery=recoveryForecast.planned;
  const reserveDraw=Math.max(0,(stored-reserveTarget)/config.reserveRecoveryTicks);
  const emergency=barriers.some(s=>s.structureType===STRUCTURE_RAMPART && s.hits<Math.min(config.defenseEmergencyHits,policy.goal(colony,record,s)));
  const needed=Math.ceil((fortificationEnergy+constructionEnergy/BUILD_POWER)/config.fortificationHorizon+rampartUpkeep);
  const desiredEngineerWork=Math.min(config.engineerWorkByLevel[level]||config.maxEngineerWork,needed);
  const consumption=constructionEnergy>100 ? BUILD_POWER : 1;
  const engineerReplacement=250/Math.max(300,CREEP_LIFE_TIME-50);
  const theoretical=colony.sources.reduce((sum,s)=>sum+s.energyCapacity/ENERGY_REGEN_TIME,0);
  const window=record.economy?.lastWindow;
  const income=window && window.ticks>=ENERGY_REGEN_TIME ? Math.min(theoretical,window.harvested/window.ticks) : theoretical;
  const replacement=colony.workers.filter(c=>c.memory.role!=='engineer').reduce((sum,c)=>sum+c.body.reduce((n,b)=>n+BODYPART_COST[b.type],0)/CREEP_LIFE_TIME,0);
  const localNetIncome=Math.max(0,income-replacement);
  const ops=record.expansion && (record.expansion.remotes || (record.expansion.remote ? [record.expansion.remote] : [])) || [];
  if(ops.length){
    const inputs=ops.map(o=>[o.room,o.sourceId,o.travel,o.carry,o.reserve!==false,o.grossIncome??10,
      o.deliverySample?.rate??-1,!!o.retiring,o.reason==='ACTIVE'].join('/')).join('|');
    const prices=profitability(name,inputs,()=>{
      const peers=new Map();
      for(const o of ops)if(!o.retiring && o.reason==='ACTIVE' && o.reserve!==false)
        peers.set(o.room,(peers.get(o.room)||0)+1);
      const result=[];
      for(const op of ops){
        const reservationShare=1/(peers.get(op.room)||1);
        result.push(reservationShare,remoteNet({...op,reservationShare}));
      }
      return result;
    },'ROUTE_OR_DELIVERY');
    ops.forEach((op,i)=>{op.reservationShare=prices[2*i];op.netIncome=prices[2*i+1];});
  }
  const productive=ops.filter(op=>!op.retiring && op.reason==='ACTIVE');
  const activeRemoteIncome=colony.hostiles.length ? 0 : productive.reduce((sum,op)=>sum+(op.deliverySample && op.deliverySample.rate>=0 ? op.netIncome||0 : 0),0);
  const estimates=ops.filter(op=>!op.retiring && (op.netIncome||0)>=config.minimumRemoteNet);
  const remoteNetIncome=estimates.length ? estimates.reduce((sum,op)=>sum+(op.netIncome||0),0)/estimates.length : 6;
  // Optional controller spending must never raise the next mine's income target.
  const baseline=record.staffing?.localWorkerWork;
  const controllerDemand=Math.min(level===8 ? 15 : Infinity,baseline ?? record.staffing?.requiredWorkerWork ?? Math.max(2,income-5));
  const towerDemand=colony.hostiles.length ? colony.structures.filter(s=>s.structureType===STRUCTURE_TOWER && s.my).length*TOWER_ENERGY_COST : 0;
  const desiredSpending=desiredEngineerWork*(consumption+engineerReplacement)+rampartUpkeep;
  const observed=window && window.ticks>=ENERGY_REGEN_TIME ? window : undefined;
  const actualUpgrade=observed ? (observed.upgradeEnergy||0)/observed.ticks : 0;
  const actualWork=observed ? (observed.workSpent||0)/observed.ticks : 0;
  const actualTower=observed ? (observed.towerRefill||0)/observed.ticks : 0;
  const expansionProvision=record.claimReserve||0;
  const demand=(record.exportDemand || 0)+(record.unfundedDemand || 0)+(baseline===undefined ? Math.max(controllerDemand,actualUpgrade) : controllerDemand)+Math.max(towerDemand,actualTower)+
    Math.max(desiredSpending,actualWork)+reserveRecovery+expansionProvision/CREEP_LIFE_TIME;
  // A funded extra WORK/CARRY/MOVE unit pays for its own replacement.
  // Keep the full operating cost in localNetIncome for the spending budget.
  const optionalWork=baseline===undefined ? 0 : Math.max(0,(record.staffing?.workerWork || 0)-baseline);
  const miningIncome=Math.max(0,income-Math.max(0,replacement-optionalWork*200/CREEP_LIFE_TIME));
  const remoteDemand=Math.max(0,demand-miningIncome);
  let sampleTick=old?.sampleTick ?? Game.time,sampleStore=old?.sampleStore ?? stored,stockDeltaPerTick=old?.stockDeltaPerTick ?? 0;
  if(Game.time-sampleTick>=500){stockDeltaPerTick=(stored-sampleStore)/(Game.time-sampleTick);sampleTick=Game.time;sampleStore=stored;}
  // The reserve slope already includes imports and spending. Use the larger
  // observed or forecast deficit rather than adding the two measurements.
  const forecastBalance=demand-miningIncome-activeRemoteIncome;
  const balance=stockDeltaPerTick<0 && stored<reserveTarget ? Math.max(forecastBalance,-stockDeltaPerTick) : forecastBalance;
  const remoteShortfall=Math.max(0,balance);
  const measuredSpawnLoad=observed?.spawnTicks ? (observed.busyTicks||0)/observed.spawnTicks : 0;
  const operatingWork=baseline===undefined ? controllerDemand : Math.max(controllerDemand,actualUpgrade);
  const available=Math.max(0,localNetIncome+activeRemoteIncome-operatingWork-towerDemand-rampartUpkeep+reserveDraw);
  const affordable=Math.floor(available/(consumption+engineerReplacement));
  const recovery=stored<=reserveFloor && stored>policy.operatingReserve(colony,record) &&
    policy.recoveryTargets(colony,record,barriers).length>0;
  const saving=record.industryProject && !colony.sites.length && !colony.hostiles.length;
  const count=ops.filter(op=>!op.retiring).length;
  const weakest=Math.max(0,Math.min(...productive.map(op=>op.netIncome||0)));
  // Admit at most one recovery prospect while a measured surplus cannot rebuild the target on schedule.
  // A mature room can survey its first mine during ledger warm-up. A complete
  // local economy window and the ordinary demand hysteresis are still required.
  const pilot=!count && observed && record.growth && record.growth.balance<(reserveTarget-stored)/config.reserveRecoveryMaxTicks;
  const slow=recoveryForecast.surplus===null ? pilot : recoveryForecast.eta===null || recoveryForecast.eta>config.reserveRecoveryMaxTicks;
  const needsMine=stored<reserveTarget && slow &&
    ops.every(op=>op.retiring || op.reason==='ACTIVE' && op.lastProductive && op.spawnEnergy>0 && op.delivered>=op.spawnEnergy);
  const pressure=balance>=2 || needsMine ? 'grow' : count && -balance>=weakest+1 && stockDeltaPerTick>=0 && stored>=reserveTarget ? 'retire' : 'hold';
  const pressureSince=old?.pressure===pressure ? old.pressureSince ?? Game.time : Game.time;
  // Target reports long-term demand. Admissions separately require sustained evidence.
  const remoteTarget=pressure==='grow' ? Math.min(config.maxRemoteRooms,count+Math.max(needsMine ? 1 : 0,Math.ceil(remoteShortfall/Math.max(2,remoteNetIncome)))) :
    pressure==='retire' ? Math.max(0,count-1) : count;
  record.budget={baseFloor,industryBacklog,recovery:recoveryForecast,pressure,pressureSince,measuredSpawnLoad,expansionProvision,stored,reserveFloor,reserveTarget,constructionEnergy,fortificationEnergy,rampartUpkeep,spending:rampartUpkeep,engineerWork:0,
    desiredEngineerWork,desiredSpending,activeRemoteIncome,remoteDemand,remoteShortfall,reserveDraw,
    remoteTarget,remoteNetIncome,localNetIncome,reserveRecovery,stockDeltaPerTick,sampleTick,sampleStore,fortificationHits,
    fortificationStage:policy.tier(colony,record,barriers),
    reason:'MAINTAIN_RESERVES'};
  const ordinary=stored>funding.protectedCash(record,undefined,stored,colony.room);
  const construction=industryBacklog>0 && stored>funding.protectedCash(record,'construction',stored,colony.room);
  const commissioned=Math.ceil(industryBacklog/BUILD_POWER/config.fortificationHorizon);
  const allowed=ordinary ? desiredEngineerWork : construction ? Math.min(commissioned,desiredEngineerWork) : 0;
  const fundedWork=Math.max(emergency || recovery ? 1 : 0,Math.min(allowed,affordable));
  const engineerWork=saving && !emergency ? Math.min(1,fundedWork) : fundedWork;
  record.budget.engineerWork=engineerWork;
  record.budget.spending+=engineerWork*(consumption+engineerReplacement);
  record.budget.reason=stored<=reserveFloor ? 'RESERVE_RECOVERY' : engineerWork<desiredEngineerWork ? 'DEFENSE_INCOME_LIMITED' : needed ? 'FUND_DEFENSES' : 'MAINTAIN_RESERVES';
}
module.exports={update,costBreakdown,remoteNet,remoteCosts,remoteSpawnLoad};
