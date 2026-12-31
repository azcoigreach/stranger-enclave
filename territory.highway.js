'use strict';
const policy=require('territory.policy');
const routes=require('territory.routes');
const intel=require('territory.intel');
const config=require('core.config');

/** @param {Room} room @param {IntelRecord} info @param {AnyStructure[]} structures */
function observe(room,info,structures){
  const deposits=[],banks=[],portals=[];
  for(const s of structures){
    const p={id:s.id,x:s.pos.x,y:s.pos.y};
    if(s.structureType===STRUCTURE_POWER_BANK)
      banks.push({...p,hits:s.hits,power:s.power,decayAt:Game.time+s.ticksToDecay});
    if(s.structureType===STRUCTURE_PORTAL){
      const d=s.destination;
      portals.push({...p,destination:'shard' in d?{shard:d.shard,room:d.room}:{room:d.roomName,x:d.x,y:d.y},
        decayAt:s.ticksToDecay===undefined?undefined:Game.time+s.ticksToDecay});
    }
  }
  for(const d of room.find(FIND_DEPOSITS))
    deposits.push({id:d.id,x:d.pos.x,y:d.pos.y,type:d.depositType,lastCooldown:d.lastCooldown,
      cooldown:d.cooldown,decayAt:Game.time+d.ticksToDecay});
  const max=config.highwaySightings;
  info.highway={banks:banks.slice(0,max),portals:portals.slice(0,max),deposits:deposits.slice(0,max),
    truncated:Math.max(banks.length,portals.length,deposits.length)>max||undefined};
}

/** @param {IntelRecord|undefined} info */
function read(info){
  const data=info?.highway;
  if(!info||!data)return;
  const age=Game.time-info.lastSeen;
  return {age,stale:age>config.intervals.highwayFresh||age<0,truncated:data.truncated,
    traffic:info.hostiles?.length||0,unsafeUntil:info.unsafeUntil,
    banks:data.banks.filter(b=>b.decayAt>Game.time),
    portals:data.portals.filter(p=>p.decayAt===undefined||p.decayAt>Game.time),
    deposits:data.deposits.filter(d=>d.decayAt>Game.time)};
}

/** @param {BotMemory} m @param {string} user @param {string} a @param {string} b */
function clear(m,user,a,b){
  return routes.transit(b,m)&&Object.values(Game.map.describeExits(a)||{}).includes(b)&&
    (m.survey?.edges[a+'/'+b]||0)<=Game.time&&intel.safe(m.intel[b],user)&&
    !require('operations.risk').tower(m.intel[b]);
}

/** Read-only multi-source BFS on the fresh, bidirectional subgraph. Never grants permission.
 * @param {BotMemory} m @param {string[]} homes */
function corridors(m,homes){
  const user=intel.username();
  /** @type {Record<string,{stage:string;returnPath:string[]}>} */
  const paths={};
  const queue=homes.filter(n=>routes.canReturn(n,n,m)&&intel.safe(m.intel[n],user)).sort();
  for(const home of queue)paths[home]={stage:home,returnPath:[home]};
  for(const from of queue){
    for(const n of Object.values(Game.map.describeExits(from)||{})){
      if(paths[n]||!clear(m,user,from,n)||!clear(m,user,n,from))continue;
      paths[n]={stage:from,returnPath:[n,...paths[from].returnPath]};
      queue.push(n);
    }
  }
  return paths;
}

/** Validate only. No work, spawn, attack or movement intents. A deployed crew
 * may retrace its approved prefix even after its sighting or permit expires.
 * @param {BotMemory} m @param {HighwayPermit} p @param {string} role
 * @param {string} from @param {boolean} [returning] */
function validate(m,p,role,from,returning=false){
  const path=p?.corridor;
  if(!Array.isArray(path)||!Array.isArray(p.roles)||!p.roles.includes(role)||
     !['powerAttacker','powerHealer','powerHauler','depositMiner','depositHauler'].includes(role)||
     !Number.isSafeInteger(p.expires)||!Number.isSafeInteger(p.maxHops)||path.length<2||
     path.length-1>p.maxHops||path.length>121||new Set(path).size!==path.length||
     path[0]!==p.home||path[path.length-1]!==p.objective||!path.includes(from)||
     !routes.canReturn(from,p.home,m)||!policy.highway(p.objective,m.block)||
     !path.every(n=>policy.operational(n,m.block)))return 'INVALID_PERMIT';
  if(!returning&&Game.time>=p.expires)return 'EXPIRED';
  const user=intel.username();
  for(let i=returning?path.indexOf(from):path.length-1;i>0;i--)
    if(!clear(m,user,path[i],path[i-1]))return 'UNSAFE_RETURN';
  if(returning)return 'RETURN_ONLY';
  for(let i=1;i<path.length;i++)if(!clear(m,user,path[i-1],path[i]))return 'UNSAFE_OUTBOUND';
  const data=read(m.intel[p.objective]);
  if(!data||data.stale||data.truncated)return 'NO_SIGHTING';
  const pool=role.startsWith('power')?data.banks:data.deposits;
  const ticks=(path.length-1)*config.intervals.scoutHop;
  return pool.some(s=>s.id===p.id&&s.decayAt>Game.time+ticks)&&p.expires>Game.time+ticks?'AUTHORIZED':'NO_SIGHTING';
}
module.exports={observe,read,corridors,validate};
