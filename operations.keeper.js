'use strict';
const corridor=require('operations.corridor');
const territory=require('territory.policy');
/** @param {KeeperTile} a @param {KeeperTile} b */
function distance(a,b){return Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));}
/** @param {Room} room @param {IntelRecord} info @param {BlockBounds} block */
function observe(room,info,block){
  const structures=room.find(FIND_STRUCTURES);
  const lairs=structures.filter(s=>s.structureType===STRUCTURE_KEEPER_LAIR).map(s=>({
    id:s.id,x:s.pos.x,y:s.pos.y,spawnAt:typeof s.ticksToSpawn==='number'?Game.time+s.ticksToSpawn:undefined}));
  const core=structures.some(s=>s.structureType===STRUCTURE_INVADER_CORE);
  if(room.controller&&!lairs.length&&!core)return;
  const center=territory.coordinates(room.name);
  const kind=core?'stronghold':lairs.length?'keeper':center.x===block.minX+4&&center.y===block.minY+4?'center':'controllerless';
  /** @type {KeeperSite[]} */
  const sites=(info.sources||[]).map(s=>({id:String(s.id),resource:RESOURCE_ENERGY,x:s.x,y:s.y,available:true,tiles:s.slots}));
  for(const m of room.find(FIND_MINERALS)){
    const tiles=[];
    for(let x=m.pos.x-1;x<=m.pos.x+1;x++)for(let y=m.pos.y-1;y<=m.pos.y+1;y++)
      if((x!==m.pos.x||y!==m.pos.y)&&!(room.getTerrain().get(x,y)&TERRAIN_MASK_WALL))tiles.push({x,y});
    sites.push({id:m.id,x:m.pos.x,y:m.pos.y,resource:m.mineralType,tiles,
      available:m.mineralAmount>0&&structures.some(s=>s.structureType===STRUCTURE_EXTRACTOR&&(!s.owner||s.my)&&distance(s.pos,m.pos)===0&&s.isActive())});
  }
  for(const site of sites)site.tiles=site.tiles.map(tile=>({...tile,lairs:lairs.filter(l=>distance(l,tile)<=6).map(l=>l.id)}));
  info.outpost={kind,lairs,sites};
}
/** @param {string} role @returns {BodyPartConstant[]} */
function body(role){
  if(role==='keeperGuard')return [...Array(24).fill(MOVE),...Array(20).fill(ATTACK),...Array(4).fill(HEAL)];
  if(role==='keeperMiner')return [...Array(10).fill(WORK),...Array(10).fill(MOVE)];
  return [...Array(12).fill(CARRY),...Array(12).fill(MOVE)];
}
/** @param {KeeperOperation} op */
function members(op){return Object.keys(op.members).map(name=>Game.creeps[name]).filter(Boolean);}
/** @param {KeeperOperation} op @param {KeeperSite} site @param {IntelRecord} info
 * @param {RoomPosition[]} path @param {number} duration */
function coverage(op,site,info,path,duration){
  if(info.lastSeen!==Game.time)return 'STALE_VISION';
  if(info.outpost?.kind==='stronghold'||info.hostiles?.some(c=>c.kind!=='keeper'))return 'ROUTE_THREAT';
  const exposed=path.filter(p=>p.roomName===op.room);
  const guard=members(op).find(c=>c.memory.role==='keeperGuard'&&!c.spawning&&c.room.name===op.room&&
    c.hits===c.hitsMax&&c.getActiveBodyparts(ATTACK)>=20&&c.getActiveBodyparts(HEAL)>=4&&distance(c.pos,site)<=4&&
    (c.ticksToLive||0)>duration+15);
  if(!guard)return 'GUARD_GAP';
  for(const p of info.hostiles||[])if(exposed.some(tile=>distance(tile,p)<=6)||distance(p,site)<=6)return 'KEEPER_ACTIVE';
  for(const lair of info.outpost?.lairs||[]){
    if(!exposed.some(tile=>distance(tile,lair)<=6)&&distance(lair,site)>6)continue;
    if(lair.spawnAt===undefined)return 'AWAIT_LAIR_TIMER';
    if(lair.spawnAt<=Game.time+duration+5)return 'WINDOW_CLOSING';
  }
  return 'COVERED';
}
/** @param {BotMemory} memory */
function update(memory){
  let op=memory.keeper;
  if(op&&!Object.keys(op.members).length&&['ROUTE_THREAT','DEPLETED','BLOCKED_ROUTE'].includes(op.reason)){
    const ledger=memory.keeperHistory||(memory.keeperHistory={});
    ledger[op.home+'/'+op.site]=op;
    delete memory.keeper;op=undefined;
  }
  if(!op){
    const candidates=[];
    for(const home of Object.keys(memory.colonies).sort()){
      const store=Game.rooms[home]?.storage,budget=memory.colonies[home].budget;
      if(!store||!budget||budget.stored-require('economy.funding').protectedCash(memory.colonies[home])<10000||Game.rooms[home].energyCapacityAvailable<3800)continue;
      for(const room of Object.keys(memory.intel).sort()){
        const info=memory.intel[room];
        if(!territory.contains(room,memory.block)||!['keeper','center'].includes(info.outpost?.kind||''))continue;
        if(info.lastSeen!==Game.time){
          const observer=Game.rooms[home].find(FIND_STRUCTURES).find(s=>s.structureType===STRUCTURE_OBSERVER&&s.my&&s.isActive());
          if(observer?.structureType===STRUCTURE_OBSERVER)observer.observeRoom(room);
          continue;
        }
        for(const site of info.outpost?.sites||[]){
          const mineral=site.resource!==RESOURCE_ENERGY;
          if(!site.available||!site.tiles.length||mineral&&!memory.mineralNeeds?.includes(site.resource))continue;
          const route=corridor.search(store.pos,new RoomPosition(site.x,site.y,room),1,memory,home,room,false);
          if(!route||route.cost>100)continue;
          const trips=Math.max(1,Math.ceil(20*(2*route.cost+2)/600));
          const replacement=(3800+1500+1200*trips)/(CREEP_LIFE_TIME-route.cost-144);
          const gross=(info.sources?.find(s=>s.id===site.id)?.capacity||0)/ENERGY_REGEN_TIME;
          if(!mineral&&gross<=replacement)continue;
          candidates.push({home,room,site,mineral,travel:route.cost,net:gross-replacement});
        }
      }
    }
    candidates.sort((a,b)=>Number(b.mineral)-Number(a.mineral)||b.net-a.net||a.travel-b.travel||a.site.id.localeCompare(b.site.id));
    const choice=candidates[0];
    if(choice)op=memory.keeper={home:choice.home,room:choice.room,site:choice.site.id,resource:choice.site.resource,
      reason:'STAGING',travel:choice.travel,members:{},costs:{},deposits:{},uptime:0,gaps:0,losses:0};
  }
  if(!op||op.lastTick===Game.time)return;
  op.lastTick=Game.time;
  const room=Game.rooms[op.home],store=room?.storage;
  for(const e of room?.getEventLog()||[]){
    if(store&&e.event===EVENT_TRANSFER&&e.data.targetId===store.id&&e.data.resourceType===op.resource&&
      Object.values(op.members).some(m=>m.id===e.objectId&&m.role==='keeperHauler'))
      op.deposits[op.resource]=(op.deposits[op.resource]||0)+e.data.amount;
  }
  for(const [name,entry] of Object.entries(op.members)){
    const c=Game.creeps[name];
    if(c){entry.id=c.id;if(c.ticksToLive)entry.expires=Game.time+c.ticksToLive;continue;}
    if(Object.values(Game.spawns).some(s=>s.spawning?.name===name))continue;
    if(entry.role!=='keeperGuard'&&entry.expires>Game.time+1)op.losses++;
    delete op.members[name];
  }
  const info=memory.intel[op.room],site=info?.outpost?.sites.find(s=>s.id===op.site);
  op.reason='STALE_VISION';
  if(site&&store&&info.lastSeen===Game.time){
    const route=corridor.search(store.pos,new RoomPosition(site.x,site.y,op.room),1,memory,op.home,op.room,false);
    const end=route?.path[route.path.length-1];
    const back=end&&corridor.search(end,store.pos,1,memory,op.home,op.room,false,true);
    if(back)op.escape={tick:Game.time,path:back.path.map(p=>({roomName:p.roomName,x:p.x,y:p.y}))};
    op.reason=!route||!back?'BLOCKED_ROUTE':!site.available?'DEPLETED':coverage(op,site,info,[...route.path,...back.path],route.cost+back.cost+10);
  }
  if(members(op).some(c=>!c.spawning&&c.memory.role==='keeperGuard'&&c.room.name===op.room))
    op.guardTicks=(op.guardTicks||0)+1;
  if(op.reason==='COVERED')op.uptime++;else op.gaps++;
}
/** @param {ColonySnapshot} colony @param {BotMemory} memory @returns {SpawnRequest|null} */
function request(colony,memory){
  const op=memory.keeper,b=memory.colonies[colony.room.name]?.budget;
  if(!op||!territory.contains(op.room,memory.block)||op.home!==colony.room.name||!b||b.stored-require('economy.funding').protectedCash(memory.colonies[colony.room.name])<5000||colony.hostiles.length||
    ['ROUTE_THREAT','BLOCKED_ROUTE','DEPLETED'].includes(op.reason)||memory.intel[op.room]?.outpost?.kind==='stronghold')return null;
  for(const role of ['keeperGuard','keeperMiner','keeperHauler']){
    const parts=body(role),lead=parts.length*CREEP_SPAWN_TIME+op.travel+25;
    const need=role==='keeperHauler'?Math.max(1,Math.ceil(20*(2*op.travel+2)/600)):1;
    if(Object.values(op.members).filter(m=>m.role===role&&m.expires>Game.time+lead).length>=need)continue;
    if(role!=='keeperGuard'&&op.reason!=='COVERED')return null;
    return {role,body:parts,targetRoom:op.room,priority:7,reason:op.reason};
  }
  return null;
}
/** @param {KeeperOperation} op @param {string} role @param {string} name @param {number} cost */
function spawned(op,role,name,cost){
  op.costs[role]=(op.costs[role]||0)+cost;
  op.members[name]={role,expires:Game.time+CREEP_LIFE_TIME+body(role).length*CREEP_SPAWN_TIME};
}
/** @param {Creep} c @param {BotMemory} memory */
function run(c,memory){
  if(c.spawning)return;
  const op=memory.keeper;
  if(!op||!op.members[c.name]||!territory.contains(op.room,memory.block)){
    require('movement.remote').recall(c,memory);return;
  }
  const info=memory.intel[op.room],site=info?.outpost?.sites.find(s=>s.id===op.site),store=Game.rooms[op.home]?.storage;
  if(!store||!site)return;
  const goal=new RoomPosition(site.x,site.y,op.room);
  const retreat=()=>{const path=corridor.search(c.pos,store.pos,1,memory,op.home,op.room,true,true);
    c.memory.task=path?'KEEPER_RETURN':'KEEPER_RETREAT_BLOCKED';
    if(path?.path.length)c.moveByPath(path.path);
    else if(!path){
      const waiting=op.escape?.path.find(p=>p.roomName===c.room.name&&
        info.outpost?.lairs.every(l=>distance(l,p)>6)&&info.hostiles?.every(h=>distance(h,p)>6));
      const local=waiting&&corridor.search(c.pos,new RoomPosition(waiting.x,waiting.y,waiting.roomName),0,memory,op.home,op.room,true,true);
      if(local?.path.length)c.moveByPath(local.path);else require('defense.civilian').flee(c,memory);
    }
    if(c.pos.isNearTo(store)&&c.store.getUsedCapacity(op.resource))c.transfer(store,op.resource);
  };
  const guard=c.memory.role==='keeperGuard';
  if(info.outpost?.kind==='stronghold'||info.hostiles?.some(p=>p.kind!=='keeper')){retreat();return;}
  if(guard){
    const enemy=c.room.name===op.room?c.pos.findClosestByRange(c.room.find(FIND_HOSTILE_CREEPS).filter(e=>distance(e.pos,site)<=8)):null;
    if(c.hits<c.hitsMax&&(!enemy||!c.pos.isNearTo(enemy)))c.heal(c);
    if(enemy&&c.pos.isNearTo(enemy)){c.attack(enemy);return;}
    const path=corridor.search(c.pos,enemy?.pos||goal,enemy?1:3,memory,op.home,op.room);
    if(path?.path.length)c.moveByPath(path.path);return;
  }
  if(c.memory.role==='keeperHauler'&&c.store.getUsedCapacity(op.resource)>0&&
    (c.store.getUsedCapacity(op.resource)>=200||c.memory.task==='KEEPER_RETURN')){retreat();return;}
  const drop=c.memory.role==='keeperHauler'&&Game.rooms[op.room]?.find(FIND_DROPPED_RESOURCES)
    .filter(r=>r.resourceType===op.resource&&distance(r.pos,site)<=1).sort((a,b)=>b.amount-a.amount)[0];
  const route=corridor.search(c.pos,drop?drop.pos:goal,1,memory,op.home,op.room,true,true);
  const end=route?.path[route.path.length-1]||c.pos;
  const back=route&&corridor.search(end,store.pos,1,memory,op.home,op.room,true,true);
  const duration=(route?.cost||0)+(back?.cost||0)+10+c.fatigue;
  if(!site.available||!route||!back||(c.ticksToLive||0)<=duration||coverage(op,site,info,[c.pos,...route.path,...back.path],duration)!=='COVERED'){
    retreat();return;
  }
  c.memory.task='KEEPER_WORK';
  if(route.path.length){c.moveByPath(route.path);return;}
  if(c.memory.role==='keeperMiner'){
    const obj=Game.getObjectById(/** @type {Id<Source>|Id<Mineral>} */(site.id));if(obj)c.harvest(obj);
  }else{

    if(drop&&c.pos.isNearTo(drop))c.pickup(drop);
  }
}
module.exports={observe,coverage,update,request,spawned,run};
