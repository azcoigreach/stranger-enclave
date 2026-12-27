'use strict';
const corridor=require('operations.corridor');
const combat=require('operations.campaign');
const cost=3150;
/** Worst cumulative damage to one advancing fighter from observed shots on the route.
 * @param {StructureTower[]} towers @param {RoomPosition[]} path @param {number} heal @param {number} work */
function exposure(towers,path,heal,work){
  const shots=towers.map(t=>Math.floor(t.store.energy/10));
  let injury=0,peak=0;
  for(let i=0;i<path.length+work;i++){
    const pos=path[Math.min(i,path.length-1)];if(!pos)break;
    let incoming=0;
    towers.forEach((t,j)=>{
      if(!shots[j]||pos.roomName!==t.pos.roomName)return;
      shots[j]--;const range=pos.getRangeTo(t.pos);
      incoming+=600*(1-0.75*Math.min(1,Math.max(0,(range-5)/15)));
    });
    peak=Math.max(peak,injury+incoming);injury=Math.max(0,injury+incoming-heal);
    if(peak>=1000)break;
  }
  return peak;
}
/** @param {Campaign} c @param {StructureSpawn|StructureTower} objective @param {AnyStructure[]} structures @param {BotMemory} memory */
function opening(c,objective,structures,memory){
  const rally=new RoomPosition(c.rally.x,c.rally.y,c.home);
  const barriers=structures.filter(s=>s.structureType===STRUCTURE_RAMPART||s.structureType===STRUCTURE_WALL);
  const cover=barriers.find(s=>s.pos.x===objective.pos.x&&s.pos.y===objective.pos.y);
  const direct=corridor.search(rally,objective.pos,1,memory,c.home,c.room,false);
  const options=direct?[undefined]:barriers.filter(s=>s!==cover);
  const choices=[];
  for(const gate of options){
    const through=direct||corridor.search(rally,objective.pos,1,memory,c.home,c.room,false,false,gate?.id);
    if(!through)continue;
    const target=gate||cover||objective;
    const path=corridor.search(rally,target.pos,1,memory,c.home,c.room,false);
    if(!path)continue;
    const rate=310-(c.assault?.repair[target.id]||0);
    if(rate<=0)continue;
    const ticks=Math.ceil(target.hits/rate);
    const total=through.cost*2+ticks+(gate&&cover?Math.ceil(cover.hits/310):0)+(target!==objective?Math.ceil(objective.hits/310):0);
    const towers=structures.filter(s=>s.structureType===STRUCTURE_TOWER).filter(s=>s.owner?.username===c.owner);
    if(total<650&&exposure(towers,through.path,24,Math.min(650,total))<700)
      choices.push({target,path,total});
  }
  return choices.sort((a,b)=>a.total-b.total||a.target.id.localeCompare(b.target.id))[0];
}
/** @param {Campaign} c @param {BotMemory} memory @param {Creep[]} team */
function update(c,memory,team){
  const room=Game.rooms[c.room],structures=room?.find(FIND_STRUCTURES)||[];
  let a=c.assault;
  if(!a){
    if(c.phase!=='survey'||!room||room.controller?.owner?.username!==c.owner||room.controller.safeMode||
      memory.intel[c.room]?.hostiles?.some(p=>p.attack||p.ranged||p.heal))return false;
    const spawn=structures.find(s=>s.structureType===STRUCTURE_SPAWN&&s.owner?.username===c.owner);
    if(!spawn)return false;
    const refillRoute=room.find(FIND_HOSTILE_CREEPS).some(b=>b.store?.energy>0&&structures.some(t=>
      t.structureType===STRUCTURE_TOWER&&b.pos.inRangeTo(t,3)));
    if(refillRoute&&combat.assess(c,memory).reason==='VIABLE_DISRUPTION')return false;
    a=c.assault={spawn:spawn.id,status:'present',tick:Game.time,towers:{},hits:{},repair:{}};
  }
  if(!room){a.status='unknown';if(c.phase!=='survey')combat.withdraw(c,'SIEGE_VISION_LOST',memory);return true;}
  let spawn=structures.filter(s=>s.structureType===STRUCTURE_SPAWN).find(s=>s.id===a.spawn);
  if(!spawn){
    a.confirmed??=Game.time;
    const remaining=structures.filter(s=>s.structureType===STRUCTURE_SPAWN).find(s=>s.owner?.username===c.owner);
    if(remaining){a.spawn=remaining.id;spawn=remaining;}
    else{
      a.status='destroyed';
      if(room.find(FIND_HOSTILE_CREEPS).length||structures.some(t=>t.structureType===STRUCTURE_TOWER&&t.store.energy>=10)){
        if(c.phase!=='recovery')combat.withdraw(c,'SECURE_ROUTE_THREATENED',memory);
      }else{c.phase='secured';c.reason='SPAWN_DESTRUCTION_CONFIRMED';}
      memory.colonies[c.home].campaignReserve=0;return true;
    }
  }
  a.status='present';
  if(c.phase==='recovery'){
    const depleted=a.refill!==undefined&&!structures.some(s=>s.structureType===STRUCTURE_TOWER&&s.store.energy>=10)&&
      !room.find(FIND_HOSTILE_CREEPS).some(b=>b.store?.energy>0);
    const opened=a.opening&&!structures.some(s=>s.id===a.opening);
    if((!depleted&&!opened)||team.length<c.minimum||team.some(b=>b.hits!==b.hitsMax||(b.ticksToLive||0)<250))return true;
    c.phase='assembly';c.started=Game.time;delete a.window;delete a.refill;
  }
  const towers=structures.filter(s=>s.structureType===STRUCTURE_TOWER).filter(s=>s.owner?.username===c.owner);
  const active=team.some(b=>b.room.name===c.room);
  let refill=false;
  for(const t of towers){
    if(t.store.energy>(a.towers[t.id]??t.store.energy)||room.getEventLog().some(e=>e.event===EVENT_TRANSFER&&e.data.targetId===t.id))refill=true;
    a.towers[t.id]=t.store.energy;
  }
  for(const s of structures){
    if(!s.hitsMax)continue;
    if(a.hits[s.id]!==undefined&&Game.time>a.tick){
      const restored=s.hits-a.hits[s.id]+(a.lastFire===a.tick&&a.lastTarget===s.id?a.damage||0:0);
      a.repair[s.id]=Math.max(0,restored/(Game.time-a.tick));
    }
    a.hits[s.id]=s.hits;
  }
  a.tick=Game.time;
  const retreat=(/** @type {string} */ reason)=>{combat.withdraw(c,reason,memory);return true;};
  if(room.controller?.owner?.username!==c.owner||room.controller.safeMode||c.losses>=c.lossLimit||
    memory.intel[c.room]?.hostiles?.some(p=>p.attack||p.ranged||p.heal)||team.some(b=>b.hits<b.hitsMax*0.4))
    return retreat('SIEGE_DEFENSE_CHANGED');
  if(active&&refill){a.refill=Game.time;return retreat('TOWER_RESUPPLIED');}
  const options=[...towers.filter(t=>t.store.energy>=10),spawn].map(objective=>({objective,choice:opening(c,objective,structures,memory)}))
    .filter(o=>o.choice).sort((x,y)=>Number(x.objective===spawn)-Number(y.objective===spawn)||
      (x.choice?.total||0)-(y.choice?.total||0)||x.objective.id.localeCompare(y.objective.id));
  const plan=options[0],choice=plan?.choice;
  if(!choice){
    if(c.phase==='survey'){delete c.assault;return false;}
    return retreat('BREACH_UNSUSTAINABLE');
  }
  const objective=plan.objective;
  const home=Game.rooms[c.home],record=memory.colonies[c.home];
  if(c.phase==='survey'){
    const spawns=Object.values(Game.spawns).filter(s=>s.room.name===c.home).length;
    const load=Object.values(Game.creeps).filter(b=>b.memory.home===c.home).reduce((sum,b)=>sum+b.body.length*3,0);
    if(load+90>spawns*1200||!home?.storage||!record.budget||home.storage.store.energy<require('economy.funding').protectedCash(record)+cost||
      home.energyCapacityAvailable<1200||home.find(FIND_HOSTILE_CREEPS).length){delete c.assault;return false;}
    c.phase='assembly';c.reason='FUNDED_SIEGE';c.minimum=3;c.budget=cost;c.started=Game.time;c.progress=Game.time;record.campaignReserve=cost;
  }
  if(!home?.storage||!record.budget||home.storage.store.energy<require('economy.funding').protectedCash(record,'campaign',home.storage.store.energy)-(record.campaignReserve||0)+c.budget-c.spent||Game.time-c.started>700||home?.find(FIND_HOSTILE_CREEPS).length)return retreat('SIEGE_SPONSOR_OR_TIME_LIMIT');
  c.objective=objective.id;a.target=choice.target.id;a.opening=choice.target.id!==objective.id?choice.target.id:undefined;
  if(c.phase==='assembly'){
    const rally=new RoomPosition(c.rally.x,c.rally.y,c.home);
    for(const b of team)combat.move(b,rally,2,c,memory);
    if(team.length<c.minimum||team.some(b=>b.room.name!==c.home||!b.pos.inRangeTo(rally,2)))return true;
    c.phase='travel';
  }
  if(team.filter(b=>b.getActiveBodyparts(HEAL)>=2).length<2||!team.some(b=>b.getActiveBodyparts(WORK)))return retreat('SIEGE_SUPPORT_LOST');
  const target=choice.target;
  // Over a complete repair cycle, two alternating gates may both lose progress.
  // Score the best observed breach time over a window, including target changes.
  if(c.phase==='engagement'&&a.lastFire!==undefined){
    if(!a.window||a.window.objective!==objective.id||choice.total<a.window.best-2)
      a.window={objective:objective.id,since:Game.time,best:choice.total};
    else if(Game.time-a.window.since>=35)return retreat('BREACH_PROGRESS_STALLED');
  }
  if(a.lastTarget===target.id&&a.lastFire===Game.time-1&&(a.repair[target.id]||0)>=(a.damage||0))a.stalled=(a.stalled||0)+1;
  else a.stalled=0;
  if(a.stalled>=3)return retreat('BREACH_REPAIRS_MATCH_DAMAGE');
  let damage=0;
  for(const b of team){
    const hurt=team.filter(v=>v.hits<v.hitsMax&&b.pos.isNearTo(v)).sort((x,y)=>x.hits-y.hits)[0];
    if(hurt&&b.getActiveBodyparts(HEAL))b.heal(hurt);
    const sapper=b.getActiveBodyparts(WORK)>0,range=sapper?1:3;
    if(b.room.name===c.room&&b.pos.inRangeTo(target,range)){
      c.phase='engagement';
      const result=sapper?b.dismantle(target):b.rangedAttack(target);
      if(result===OK)damage+=sapper?50*b.getActiveBodyparts(WORK):10*b.getActiveBodyparts(RANGED_ATTACK);
    }else combat.move(b,target.pos,range,c,memory);
  }
  if(damage){a.lastFire=Game.time;a.lastTarget=target.id;a.damage=damage;}
  c.reason='SIEGE_'+target.structureType.toUpperCase();return true;
}
module.exports={update,exposure,opening};
