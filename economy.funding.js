'use strict';
const config=require('core.config');
const industryTypes=[STRUCTURE_EXTRACTOR,STRUCTURE_TERMINAL,STRUCTURE_LAB,STRUCTURE_FACTORY,STRUCTURE_OBSERVER,STRUCTURE_POWER_SPAWN];

/** Reconcile mission balances even between budget samples. Legacy budgets already include them.
 * @param {ColonyRecord} rec */
function floor(rec){
  return rec.budget?.baseFloor===undefined ? rec.budget?.reserveFloor || 0 :
    rec.budget.baseFloor+(rec.claimReserve || 0)+(rec.campaignReserve || 0);
}
/** @param {ColonyRecord} rec */
function bridge(rec){
  const b=rec.incomeBridge;
  return !b ? 0 : b.until===undefined ? b.amount : Math.ceil(b.amount*Math.max(0,b.until-Game.time)/CREEP_LIFE_TIME);
}
/** @param {ColonyRecord} rec */
function project(rec){
  const queued=rec.industryProject?.cost ?? Math.max(0,(rec.industryProject?.requiredStorage || 0)-(rec.budget?.reserveFloor || 0));
  return Math.max(queued,rec.budget?.industryBacklog || 0);
}
/** Cash collateral required while the claim coordinator reassesses a funded mission.
 * Its development buffer already includes the scheduled project.
 * @param {ColonyRecord} rec */
function claimSupport(rec){
  if(!rec.claimReserve || !rec.growth)return 0;
  return Math.max(0,(rec.growth.extra || 0)-project(rec))+
    Math.ceil(Math.max(0,-require('economy.growth').uncommittedIncome(rec))*CREEP_LIFE_TIME);
}
/** Only the outstanding storage leg still needs cash. Cargo in flight has already been paid.
 * @param {ColonyRecord} rec @param {Room} [room] */
function queuedEnergy(rec,room){
  const job=rec.industry?.haul;
  if(!job || job.resource!==RESOURCE_ENERGY)return 0;
  const source=room?.storage || Game.getObjectById?.(job.from);
  if(!source || source.id!==job.from || source.structureType && source.structureType!==STRUCTURE_STORAGE)return 0;
  const home=room || source.room;
  if(!home)return 0;
  const carried=require('industry.stock').crew(home).reduce((n,c)=>{
    const trip=c.memory.industryJob;
    return n+(trip?.from===job.from && trip.to===job.to && trip.resource===job.resource ? c.store.energy : 0);
  },0);
  return Math.max(0,job.amount-carried);
}
/** Ordinary expenses save the whole outstanding quote. Existing contracts can draw
 * their own funds when the colony has only partially financed the next mine.
 * @param {ColonyRecord} rec @param {'startup'|'industry'|'forward'|'replacement'|'campaign'|'construction'|'haul'} [owner]
 * @param {number} [stored] @param {Room} [room] */
function protectedCash(rec,owner,stored,room){
  const industry=project(rec),forward=rec.forwardReserve || 0;
  const haul=queuedEnergy(rec,room);
  const development=owner==='forward' && !rec.claimReserve ? Math.max(0,(rec.growth?.extra || 0)-industry) : 0;
  const senior=floor(rec)+bridge(rec)+industry+forward+claimSupport(rec)+development+haul+(rec.spawnRefill?.amount || 0);
  let capital=(owner==='startup' ? 0 : rec.investment?.remaining || 0)+
    (owner==='replacement' ? 0 : rec.replacementReserve || 0);
  if(stored!==undefined && (owner==='industry' || owner==='forward' || owner==='campaign' || owner==='construction' || owner==='haul'))
    capital=Math.min(capital,Math.max(0,stored-senior));
  const projectDraw=owner==='industry' ? industry : owner==='construction' ? rec.budget?.industryBacklog || 0 : 0;
  return senior+capital-projectDraw-(owner==='forward' ? forward : 0)-(owner==='haul' ? haul : 0);
}
/** A workforce lifetime amortizes individual births and deliveries. Only internal receipts
 * repeated in two independent windows can support a recurring commitment.
 * @param {EconomyObservation|undefined} ledger @param {string} home
 * @param {{tick:number;rates:{imports:number}|null}} [prior] */
function observe(ledger,home,prior){
  const rows=[ledger?.previous?.rooms[home],ledger?.current.rooms[home]].filter(
    (/** @type {ObservedRoom|undefined} */ row)=>row && row.ticks>=ENERGY_REGEN_TIME);
  let ticks=0,net=0,out=0,delta=0,intervals=0,imports=Infinity;
  for(const row of rows){
    if(!row)continue;
    const f=row.flows;
    ticks+=row.ticks;
    const remote=Object.values(row.routes).reduce((sum,r)=>sum+r.delivered,0);
    net+=f.localHarvest+remote-f.spawnEnergy-f.upgradeEnergy-f.buildEnergy-f.repairEnergy-f.towerEnergy-f.linkLoss-f.transferFees-f.marketFees;
    out+=f.terminalOut+f.groundOut+f.externalOut+f.sold;
    imports=Math.min(imports,(f.terminalIn+f.groundIn)/row.ticks);
    delta+=row.storageDelta;intervals+=row.storageIntervals;
  }
  if(ticks<CREEP_LIFE_TIME)return null;
  // At rotation the new window needs one source cycle to establish its rate.
  // Carry forward only previously corroborated imports from this same history.
  const previous=ledger?.previous,current=ledger?.current;
  const rotating=previous && current && previous.to+1===current.from && (current.rooms[home]?.ticks ?? 0)<ENERGY_REGEN_TIME &&
    prior?.rates && prior.tick>=previous.from && prior.tick<=current.to+1;
  const reliable=rows.length===2 ? imports : rotating ? Math.min(imports,prior.rates?.imports ?? 0) : 0;
  return {balance:net/ticks,exports:out/ticks,imports:reliable,trend:intervals ? delta/intervals : null};
}
/** @param {ReturnType<typeof observe>} rates @param {number} stored @param {number} target
 * @param {number} obligations @param {number} promised */
function forecast(rates,stored,target,obligations,promised){
  const gap=Math.max(0,target+obligations-stored);
  const desired=Math.max(0,target-stored)/config.reserveRecoveryTicks;
  const surplus=rates ? rates.balance+rates.imports-Math.max(promised,rates.exports) : null;
  const sustainable=gap ? Math.max(0,surplus ?? 0)*config.reserveRecoveryShare : 0;
  const planned=Math.min(gap/config.reserveRecoveryTicks,sustainable);
  return {desired,sustainable,planned,surplus,deficit:surplus===null ? null : Math.max(0,-surplus),trend:rates?.trend ?? null,
    eta:!gap ? 0 : sustainable>0 ? Math.ceil(gap/sustainable) : null,
    reason:!gap ? 'TARGET_FUNDED' : surplus===null ? 'OBSERVING_SURPLUS' : surplus<=0 ? 'NO_OPERATING_SURPLUS' : 'RECOVERING'};
}
module.exports={industryTypes,floor,bridge,project,queuedEnergy,protectedCash,observe,forecast};
