'use strict';
const territory=require('territory.policy');
const limits=require('core.config').intervals;

// Optional requests are rebuilt each tick. Only accepted intents survive a reset.
let tick=-1;
/** @type {Map<string,number>} */
const requests=new Map();
/** @param {BotMemory} m @param {string} name @param {'campaign'|'keeper'} kind */
function request(m,name,kind){
  if(!territory.operational(name,m.block))return;
  if(tick!==Game.time){requests.clear();tick=Game.time;}
  requests.set(name,Math.max(requests.get(name)||0,kind==='campaign'?4:2));
}

/** @param {BotMemory} m @param {string} name */
function pending(m,name){
  return m.survey?.observations?.[name]?.tick===Game.time;
}

/** Called after real vision has been processed and before scout spawns or leases.
 * @param {BotMemory} m @param {ColonySnapshot[]} colonies */
function run(m,colonies){
  const survey=require('operations.survey');
  const saved=m.survey;
  if(saved?.observerRetry)for(const [name,until] of Object.entries(saved.observerRetry))
    if(until<=Game.time||Game.rooms[name])delete saved.observerRetry[name];
  if(saved?.observations)for(const [name,order] of Object.entries(saved.observations)){
    if(order.tick===Game.time)continue;
    if(m.intel[name]?.lastSeen!==Game.time)(saved.observerRetry||={})[name]=Game.time+limits.observerRetry;
    delete saved.observations[name];
  }
  const observers=colonies.flatMap(c=>c.structures.filter(
    /** @returns {s is StructureObserver} */ s=>s.structureType===STRUCTURE_OBSERVER&&s.my&&s.isActive()));
  if(!observers.length||!require('core.runtime').optionalWorkAllowed())return;
  const state=survey.registry(m);
  const names=[];
  for(let x=m.block.minX-1;x<=m.block.maxX+1;x++)for(let y=m.block.minY-1;y<=m.block.maxY+1;y++)
    names.push(territory.roomName(x,y));
  const candidates=[];
  const objectives=survey.objectives(m);
  const intel=require('territory.intel'),user=intel.username();
  for(const name of names){
    if(Game.rooms[name]||state.leases[name]||state.observerRetry?.[name]||pending(m,name))continue;
    const info=m.intel[name],age=info?Game.time-info.lastSeen:Infinity;
    const requested=tick===Game.time?requests.get(name)||0:0;
    if(!requested&&age<survey.horizon(name,1,objectives))continue;
    if(!require('territory.routes').transit(name,m))continue;
    const blind=!info||!intel.probe(info,user);
    const priority=Math.max(requested,blind?3:objectives.productive.has(name)?2:1);
    candidates.push({name,priority,age});
  }
  // Periodic age-only selection prevents repeated recon from starving discovery.
  const byAge=Game.time%limits.observerRotate===0;
  candidates.sort((a,b)=>(byAge?0:b.priority-a.priority)||b.age-a.age||a.name.localeCompare(b.name));
  const busy=new Set(Object.values(state.observations||{}).map(o=>o.id));
  for(const o of observers.sort((a,b)=>a.id.localeCompare(b.id))){
    if(busy.has(o.id))continue;
    const p=territory.coordinates(o.pos.roomName);
    const target=candidates.find(({name})=>{
      const q=territory.coordinates(name);
      return !pending(m,name)&&!state.observerRetry?.[name]&&Math.max(Math.abs(p.x-q.x),Math.abs(p.y-q.y))<=OBSERVER_RANGE;
    });
    if(!target)continue;
    const {name}=target;
    if(o.observeRoom(name)===OK)(state.observations||={})[name]={id:o.id,tick:Game.time};
    else (state.observerRetry||={})[name]=Game.time+limits.observerRetry;
  }
}
module.exports={request,pending,run};
