'use strict';
const config=require('core.config');
const travel=require('economy.travel');
const movement=require('movement.local');
const policy=require('defense.policy');

/** Persistent targets prevent engineers constantly chasing whichever distant wall is weakest.
 * During reserve recovery, one funded engineer strengthens the planned perimeter.
 * @param {Creep} creep @param {ColonySnapshot} colony @param {BlockBounds} block @param {Map<string,number>} reservations
 * @param {WorkerTurn} [work] */
function run(creep,colony,block,reservations,work = {}) {
  const job=work.assignments?.current(creep.name);
  // A supply trip must not replace the engineer's last work destination.
  const preferred=job && job.type!=='ENGINEER_WITHDRAW' ? job.target : creep.memory.workTarget;
  const accessible=(/** @type {{id:string}} */ target)=>!travel.blocked(creep,work,target.id);
  const record=Memory.enclave && Memory.enclave.colonies[colony.room.name], budget=record && record.budget;
  const storage=colony.room.storage;
  if (!record || !budget || !storage || !storage.my) {creep.memory.task='ENGINEER_WAIT_STORAGE';return;}
  const barriers=colony.structures.filter(s => (s.structureType===STRUCTURE_WALL || s.structureType===STRUCTURE_RAMPART && s.my) && policy.goal(colony,record,s)>0);
  const critical=barriers.filter(s=>accessible(s) && s.structureType===STRUCTURE_RAMPART && s.hits<config.defenseEmergencyHits)
    .sort((a,b)=>a.hits-b.hits || a.id.localeCompare(b.id)).find(()=>true);
  const stored=storage.store.getUsedCapacity(RESOURCE_ENERGY);
  const recovery=stored<=budget.reserveFloor && stored>policy.operatingReserve(colony,record)
    ? policy.recoveryTargets(colony,record,barriers) : [];
  // The towers already repair the weakest fragile rampart each peaceful tick.
  const towerCover=critical && require('defense.basic').repairTarget(colony)===critical && !colony.hostiles.length && colony.structures.some(s=>s.structureType===STRUCTURE_TOWER &&
    s.my && s.store.getUsedCapacity(RESOURCE_ENERGY)>=500);
  const urgent=towerCover && recovery.some(s=>s!==critical) ? undefined : critical;
  const funding=require('economy.funding');
  const reserved=reservations.get('pickup:'+storage.id)||0;
  const available=stored-reserved;
  const backlog=budget.industryBacklog || 0;
  const ordinaryCash=backlog ? available-funding.protectedCash(record,undefined,stored,colony.room) : available;
  const energy=creep.store.getUsedCapacity(RESOURCE_ENERGY);
  if(!energy)delete creep.memory.industryConstruction;
  const projectOnly=backlog>0 && (creep.memory.industryConstruction || ordinaryCash<=0 &&
    available>funding.protectedCash(record,'construction',stored,colony.room));
  const site=colony.sites.filter(s=>accessible(s) && (!projectOnly || funding.industryTypes.some(t=>t===s.structureType))).sort((a,b)=>{
    const priority=(/** @type {BuildableStructureConstant} */ t)=>t===STRUCTURE_RAMPART ? 0 : t===STRUCTURE_WALL ? 2 : 1;
    return priority(a.structureType)-priority(b.structureType)||
      Number(b.id===preferred)-Number(a.id===preferred)||a.id.localeCompare(b.id);
  }).find(()=>true);
  if (!energy) {
    const guard=record.perimeterMigration?.guard;
    const assigned=colony.workers.filter(c=>c.memory.role==='engineer' && !c.spawning).sort((a,b)=>a.name.localeCompare(b.name));
    const index=assigned.findIndex(c=>c.name===creep.name);
    const workAhead=assigned.slice(0,Math.max(0,index)).reduce((sum,c)=>sum+c.getActiveBodyparts(WORK),0);
    if(!urgent && guard?.creep!==creep.name && workAhead>=budget.engineerWork){creep.memory.task='ENGINEER_FUNDING_PAUSE';return;}

    const project=site && funding.industryTypes.some(type=>type===site.structureType) && guard?.creep!==creep.name;
    const floor=urgent ? 0 : recovery.length ? policy.operatingReserve(colony,record) :
      funding.protectedCash(record,project ? 'construction' : undefined,stored,colony.room);
    const amount=Math.min(available-floor,creep.store.getFreeCapacity(RESOURCE_ENERGY));
    if (amount<=0) {creep.memory.task='ENGINEER_RESERVE_PAUSE';return;}
    if (!accessible(storage)) {creep.memory.task='ENGINEER_WAIT_STORAGE';return;}
    return travel.perform(work,creep,storage,1,'ENGINEER_WITHDRAW',()=>{
      const result=creep.withdraw(storage,RESOURCE_ENERGY,amount);
      if(result===OK){
        reservations.set('pickup:'+storage.id,reserved+amount);
        if(project && backlog>0 && amount>ordinaryCash && !urgent && !recovery.length)creep.memory.industryConstruction=true;
      }
      return result;
    },block);
  }
  const guard=record?.perimeterMigration?.guard;
  if(guard && guard.creep===creep.name && !critical){
    const site=colony.sites.find(s=>s.structureType===STRUCTURE_RAMPART && s.pos.x===guard.x && s.pos.y===guard.y);
    const target=colony.room.getPositionAt(guard.x,guard.y);
    creep.memory.task=site ? 'ENGINEER_BUILD_CONVERTED_GATE' : 'ENGINEER_GUARD_CONVERSION';
    if(site)creep.memory.lastAction=creep.build(site);
    if(target && !creep.pos.inRangeTo(target,3))movement.move(creep,target,3,block);
    return;
  }
  const goal=(/** @type {AnyStructure} */ s)=>policy.goal(colony,record,s);
  const tier=policy.tier(colony,record,barriers);
  const repairable=barriers.filter(s=>accessible(s) && s.hits<Math.min(tier,goal(s),s.hitsMax));
  const saved=repairable.find(s=>s.id===preferred);
  const recovering=recovery.filter(s=>accessible(s) && (!towerCover || s!==critical));
  const stage=policy.tier(colony,record,recovering);
  const candidates=recovering.filter(s=>s.hits<stage);
  const repair=candidates.find(s=>s.id===preferred) ||
    candidates.sort((a,b)=>a.hits-b.hits || a.id.localeCompare(b.id)).find(()=>true);
  const target=urgent || (projectOnly && site) || repair || site || saved || repairable.sort((a,b)=>a.hits-b.hits || creep.pos.getRangeTo(a)-creep.pos.getRangeTo(b) || a.id.localeCompare(b.id))[0];
  if (!target) {delete creep.memory.workTarget;creep.memory.task='ENGINEER_READY';return;}
  creep.memory.workTarget=target.id;
  if (target===site) return travel.perform(work,creep,site,3,'ENGINEER_BUILD',()=>creep.build(site),block);
  const task=target===urgent ? 'ENGINEER_SAVE_RAMPART' : 'ENGINEER_FORTIFY';
  travel.perform(work,creep,target,3,task,()=>creep.repair(/** @type {Structure} */ (target)),block);
}
module.exports={run};
