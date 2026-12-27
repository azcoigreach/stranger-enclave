'use strict';
const corridor=require('operations.corridor');
const territory=require('territory.policy');
/** @param {Room} room */
function inventory(room){
  const rows=[];
  for(const item of room.find(FIND_DROPPED_RESOURCES)){
    // Loose resources lose ceil(amount/1000) every tick.
    let amount=item.amount,ticks=0;while(amount>0){amount-=Math.ceil(amount/1000);ticks++;}
    rows.push({item,type:item.resourceType,amount:item.amount,ttl:ticks});
  }
  for(const item of [...room.find(FIND_RUINS),...room.find(FIND_TOMBSTONES)]){
    for(const type of /** @type {ResourceConstant[]} */(Object.keys(item.store)))
      if(item.store[type]>0)rows.push({item,type,amount:item.store[type],ttl:item.ticksToDecay});
  }
  const protectedTiles=room.find(FIND_STRUCTURES).filter(s=>s.structureType===STRUCTURE_RAMPART&&!s.my&&!s.isPublic);
  return rows.filter(row=>!protectedTiles.some(s=>s.pos.x===row.item.pos.x&&s.pos.y===row.item.pos.y)).sort((a,b)=>Number(b.type!==RESOURCE_ENERGY)-Number(a.type!==RESOURCE_ENERGY)||a.ttl-b.ttl||a.item.id.localeCompare(b.item.id));
}
/** @param {Campaign} c @param {BotMemory} m */
function clear(c,m){
  const room=Game.rooms[c.room],info=m.intel[c.room];
  return room&&info?.lastSeen===Game.time&&!info.hostiles?.length&&!room.controller?.safeMode&&
    !room.find(FIND_STRUCTURES).some(s=>s.structureType===STRUCTURE_INVADER_CORE||s.structureType===STRUCTURE_TOWER&&!s.my&&s.store.energy>=10)&&
    c.members.some(n=>{const g=Game.creeps[n];return g&&!g.spawning&&g.room.name===c.room&&g.hits>=g.hitsMax*0.7&&g.getActiveBodyparts(RANGED_ATTACK)>0;});
}
/** @param {Campaign} c @param {BotMemory} m @param {RoomPosition} from @param {ResourceConstant} type @param {Map<string,number>} reserved @param {boolean} [occupancy] */
function destination(c,m,from,type,reserved,occupancy=true){
  const choices=[];
  for(const room of Object.values(Game.rooms)){
    if(!room.controller?.my||!territory.contains(room.name,m.block)||room.find(FIND_HOSTILE_CREEPS).length)continue;
    for(const sink of [room.storage,room.terminal]){
      if(!sink?.my||!sink.isActive())continue;
      const free=sink.store.getFreeCapacity(type)-(reserved.get(sink.id)||0);
      if(free<=0)continue;
      const path=corridor.search(from,sink.pos,1,m,c.home,c.room,occupancy,true);
      if(path)choices.push({sink,free,path});
    }
  }
  return choices.sort((a,b)=>a.path.cost-b.path.cost||a.sink.id.localeCompare(b.sink.id))[0];
}
/** @param {BotMemory} m */
function update(m){
  const c=m.campaign;if(!c||!territory.contains(c.room,m.block))return;
  const room=Game.rooms[c.room],home=Game.rooms[c.home];
  let s=c.salvage;
  const secured=clear(c,m);
  const rows=room&&secured?inventory(room):[];
  if(!s){
    if(!rows.length||!['secured','recovery','withdrawal'].includes(c.phase)||
      c.phase==='withdrawal'&&c.reason!=='OBJECTIVE_CLEARED'||!home?.storage)return;
    const budget=m.colonies[c.home]?.budget;
    if(!budget||home.storage.store.energy<require('economy.funding').protectedCash(m.colonies[c.home])+800||home.energyCapacityAvailable<400)return;
    const origin=home.storage.pos;
    if(!rows.some(r=>{const path=corridor.search(origin,r.item.pos,1,m,c.home,c.room,false);
      const out=destination(c,m,r.item.pos,r.type,new Map(),false);
      return path&&out&&r.ttl>24+path.cost+out.path.cost;}))return;
    s=c.salvage={phase:'collect',reason:'GUARD_CLEARANCE',resume:c.phase,limit:800,cost:0,losses:0,actors:{},picked:{},delivered:{},lost:{}};
    c.budget+=s.limit;c.logisticsPending=true;c.phase='salvaging';
    m.colonies[c.home].campaignReserve=(m.colonies[c.home].campaignReserve||0)+s.limit;
  }
  if(s.phase==='complete'||s.lastTick===Game.time)return;
  s.lastTick=Game.time;
  // Prior tick's actor IDs survive deaths and global resets.
  for(const dest of Object.values(Game.rooms).filter(r=>r.controller?.my)){
    for(const e of dest.getEventLog()){
      if(e.event===EVENT_TRANSFER&&(e.data.targetId===dest.storage?.id||e.data.targetId===dest.terminal?.id)&&
        Object.values(s.actors).some(a=>a.id===e.objectId)){
        const type=/** @type {ResourceConstant} */(e.data.resourceType);
        s.delivered[type]=(s.delivered[type]||0)+e.data.amount;
        const actor=Object.values(s.actors).find(a=>a.id===e.objectId);
        if(actor?.cargo)actor.cargo[type]=Math.max(0,(actor.cargo[type]||0)-e.data.amount);
      }
    }
  }
  const pickups=new Map(),capacity=new Map();
  let carrying=false;
  for(const [name,a] of Object.entries(s.actors).sort(([x],[y])=>Number(Boolean(Game.creeps[y]?.store.getUsedCapacity()))-Number(Boolean(Game.creeps[x]?.store.getUsedCapacity()))||x.localeCompare(y))){
    const creep=Game.creeps[name];
    if(!creep){
      if(Object.values(Game.spawns).some(sp=>sp.spawning?.name===name))continue;
      for(const [type,amt] of Object.entries(a.cargo||{}))s.lost[type]=(s.lost[type]||0)+(amt||0);
      delete s.actors[name];s.losses++;continue;
    }
    if(creep.spawning)continue;
    a.id=creep.id;
    if(a.resource&&a.intentTick===Game.time-1){
      const delta=creep.store[a.resource]-a.previous;
      if(delta>0)s.picked[a.resource]=(s.picked[a.resource]||0)+delta;
    }
    a.cargo={...creep.store};delete a.intentTick;delete a.reserved;delete a.pickup;delete a.sink;
    const loaded=/** @type {ResourceConstant[]} */(Object.keys(creep.store)).find(t=>creep.store[t]>0);
    if(loaded){
      carrying=true;const dest=destination(c,m,creep.pos,loaded,capacity);
      if(!dest){creep.memory.task='SALVAGE_WAIT_SAFE_SINK';require('defense.civilian').flee(creep,m);continue;}
      const qty=Math.min(creep.store[loaded],dest.free);
      a.sink=dest.sink.id;capacity.set(a.sink,(capacity.get(a.sink)||0)+qty);
      if(creep.pos.isNearTo(dest.sink))creep.transfer(dest.sink,loaded,qty);
      else if(dest.path.path.length)creep.moveByPath(dest.path.path);
      continue;
    }
    let assigned=false;
    for(const row of s.losses<c.lossLimit?rows:[]){
      const key=row.item.id+'/'+row.type,available=row.amount-(pickups.get(key)||0);
      if(available<=0)continue;
      const path=corridor.search(creep.pos,row.item.pos,1,m,c.home,c.room,true,true);
      const adjacent=creep.pos.isNearTo(row.item);
      const dest=destination(c,m,adjacent?creep.pos:row.item.pos,row.type,capacity,adjacent);
      if(!path||!dest||Math.min(row.ttl,creep.ticksToLive||0)<=path.cost+dest.path.cost+2)continue;
      const escort=c.members.map(n=>Game.creeps[n]).some(g=>g&&!g.spawning&&g.room.name===c.room&&
        g.getActiveBodyparts(RANGED_ATTACK)>0&&g.hits>=g.hitsMax*0.7&&g.pos.inRangeTo(row.item,8)&&(g.ticksToLive||0)>path.cost+dest.path.cost+2);
      if(!escort)continue;
      const qty=Math.min(available,creep.store.getFreeCapacity(),dest.free);
      // pickup has no amount argument, so an unsplittable partial reservation must wait.
      const sinkSpace='resourceType' in row.item?Math.min(creep.store.getFreeCapacity(),row.amount):qty;
      if(sinkSpace>dest.free)continue;
      a.pickup=row.item.id;a.sink=dest.sink.id;a.reserved=qty;pickups.set(key,(pickups.get(key)||0)+qty);
      capacity.set(a.sink,(capacity.get(a.sink)||0)+sinkSpace);assigned=true;
      if(adjacent){
        a.resource=row.type;a.previous=creep.store[row.type];
        const result='resourceType' in row.item?creep.pickup(row.item):creep.withdraw(row.item,row.type,qty);
        if(result===OK)a.intentTick=Game.time;
      }else if(path.path.length)creep.moveByPath(path.path);
      break;
    }
    if(!assigned&&home?.storage)require('operations.campaign').move(creep,home.storage.pos,2,c,m);
  }
  s.reason=secured?'GUARD_CLEARANCE':'ESCORT_OR_ROUTE_LOST';
  const exhausted=s.cost===s.limit&&!pickups.size;
  if((!rows.length||exhausted&&!Object.keys(s.actors).some(n=>Game.creeps[n]?.spawning||Object.values(Game.spawns).some(sp=>sp.spawning?.name===n))||s.losses>=c.lossLimit)&&!carrying&&!Object.values(s.actors).some(a=>a.intentTick===Game.time)){
    const outside=Object.keys(s.actors).some(n=>Game.creeps[n]&&!Game.creeps[n].room.controller?.my);
    if(outside){s.reason='RETURN_EMPTY_CARRIERS';return;}
    s.phase='complete';c.logisticsPending=false;c.phase=s.resume;
    m.colonies[c.home].campaignReserve=Math.max(0,(m.colonies[c.home].campaignReserve||0)-(s.limit-s.cost));
  }
}
/** @param {ColonySnapshot} colony @param {BotMemory} m @returns {SpawnRequest|null} */
function request(colony,m){
  const c=m.campaign,s=c?.salvage;if(!c||!s||!c.logisticsPending||!clear(c,m)||c.home!==colony.room.name||
    colony.hostiles.length||s.cost+400>s.limit||c.spent+400>c.budget)return null;
  return {role:'salvageHauler',body:[CARRY,CARRY,CARRY,CARRY,MOVE,MOVE,MOVE,MOVE],priority:8,targetRoom:c.room,reason:'FUNDED_SALVAGE'};
}
module.exports={update,request,inventory,destination};
