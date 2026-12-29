'use strict';
let cold=true,counts,times,depth=0;
const variant='SCENARIO_VARIANT'.split('-')[0];
function setup(){
  const m=require('core.memory').initialize();
  for(let a=1;a<=9;a++)for(let b=a<=5?0:1;b<=9;b++){
    const n='W'+a+'N'+b;
    if(n!=='W1N1')m.intel[n]={lastSeen:0,kind:b?'controller':'controllerless',sources:[],npc:false,hostileParts:{},exits:Object.values(Game.map.describeExits(n)||{})};
  }
  for(const c of Object.values(Game.creeps)){
    const name=c.room.name;
    c.memory.home=name;
    const sources=c.room.find(FIND_SOURCES).sort((a,b)=>a.pos.x-b.pos.x);
    c.memory.sourceId=sources[Number(c.name[0])||0]?.id;
    if(c.memory.role.startsWith('remote')){
      const home=name.slice(0,-1)+(name.endsWith('7')?'6':'4');
      Object.assign(c.memory,{home,targetRoom:name});
      m.colonies[home]={expansion:{reason:'ACTIVE',remotes:[{room:name,sourceId:sources[0].id,travel:35,carry:18,reserve:true,
        grossIncome:10,checked:0,delivered:0,spawnEnergy:0,reason:'ACTIVE'}]}};
    }
  }
}
function instrument(obj,key,label){
  const fn=obj[key];
  obj[key]=function(...args){
    const name=label||args[1].split(':')[0],start=Game.cpu.getUsed(),nested=depth;
    counts[name]=(counts[name]||0)+1;
    try{return fn.apply(this,args);}finally{
      const elapsed=Game.cpu.getUsed()-start;
      times[name]=(times[name]||0)+elapsed-(depth-nested);
      depth=nested+elapsed;
    }
  };
}
// Only the movement diagnostic wraps entry points. Match calls to resolved
// displacements on the next tick, including border crossings. Never write Memory.
let priorMoves,requests,elapsed,nesting;
function measureMovement(obj,key){
  const fn=obj[key];
  obj[key]=function(creep,...args){
    if(nesting)return fn.call(this,creep,...args);
    requests.add(creep.id);
    const start=Game.cpu.getUsed();
    nesting=true;
    try{return fn.call(this,creep,...args);}
    finally{nesting=false;elapsed+=Game.cpu.getUsed()-start;}
  };
}
module.exports.loop=function(){
  if(variant==='movement'){
    requests=new Set();elapsed=0;nesting=false;
    if(cold){
      for(const [mod,keys] of [['movement.local',['move']],['movement.remote',['travel','enterRoom','approach','park']],
        ['defense.movement',['move','flee','disengage']]]){
        for(const key of keys)measureMovement(require(mod),key);
      }
    }
  }
  if(Game.time===1)setup();
  if(variant==='profile'&&Game.time===1)Memory.enclave.profileTicks=100;
  // Keep every economic input. Only omit the dedicated crew timing calls.
  if(cold&&variant==='quiet'){
    const o=require('reporting.observation');
    o.SAMPLE_INTERVAL=0;
  }
  if(variant==='trace'){
    counts={};times={};depth=0;
    if(cold){
      instrument(require('core.runtime'),'guard');
      for(const [mod,key] of [['colony.snapshot','create'],['movement.local','move'],['economy.stations','blockStations'],
        ['economy.demand','localWorkforce'],['operations.survey','wants'],['reporting.observation','record']])
        instrument(require(mod),key,mod);
    }
    if(cold)instrument(RoomPosition.prototype,'findPathTo','findPathTo');
    for(const k of ['getRoomStatus','describeExits','findRoute'])instrument(Game.map,k,k);
  }
  const values=Object.values,keys=Object.keys;
  if(variant==='trace'){
    Object.values=obj=>{
      if(obj===Game.creeps)counts.rosters=(counts.rosters||0)+1;
      return values(obj);
    };
    Object.keys=obj=>{
      if(obj===Memory.creeps)counts.cleanup=(counts.cleanup||0)+1;
      return keys(obj);
    };
  }
  const start=Game.cpu.getUsed();
  try{require('bot').loop();}finally{if(variant==='trace'){Object.keys=keys;Object.values=values;}}
  const cpu=Game.cpu.getUsed()-start,m=Memory.enclave;
  // Mimic in-game console work after the loop, without making external requests.
  let poll;
  if(variant==='poll' && Game.time%100===0){
    const before=Game.cpu.getUsed();
    JSON.stringify(scoutReport());
    const scouts=Game.cpu.getUsed();
    JSON.stringify(Object.keys(m.colonies).map(n=>roomReport(n).policy));
    poll={scouts:scouts-before,policies:Game.cpu.getUsed()-scouts};
  }
  // Report execution distribution outside the loop timer in diagnostic runs.
  const jobs=variant==='trace' && typeof cpuReport==='function'?Object.entries(cpuReport()?.schedule||{})
    .filter(([,row])=>row.last===Game.time).map(([key])=>key):undefined;
  const actors=Object.values(Game.creeps),rooms=Object.values(Game.rooms).filter(r=>r.controller?.my);
  const events=rooms.flatMap(r=>r.getEventLog()),harvest=new Set(events.filter(e=>e.event===EVENT_HARVEST).map(e=>e.data.targetId));
  const carriers=new Set(actors.filter(c=>['hauler','remoteHauler','distributor'].includes(c.memory.role)).map(c=>c.id));
  const sum=k=>events.filter(e=>e.event===k).reduce((n,e)=>n+e.data.amount,0);
  const ages=Object.entries(m.intel).filter(([n,i])=>i.kind==='controller' && !Game.rooms[n]?.controller?.my)
    .map(([,i])=>Game.time-i.lastSeen).sort((a,b)=>a-b);
  // New managed bodies are named role-home-birthTick-sequence. Seed names have no dash.
  const replacements=actors.filter(c=>!c.spawning&&c.name.includes('-')&&
    c.ticksToLive===(c.getActiveBodyparts(CLAIM)?CREEP_CLAIM_LIFE_TIME:CREEP_LIFE_TIME)-1);
  const s=Game.rooms.W7N6.find(FIND_SOURCES).find(s=>s.pos.x===10);
  let movement;
  if(variant==='movement'){
    const positions=new Map(actors.map(c=>[c.id,c.pos.roomName+'/'+c.pos.x+'/'+c.pos.y]));
    if(priorMoves&&priorMoves.tick===Game.time-1){
      const resolved=priorMoves.starts.filter(([id,pos])=>positions.has(id)&&positions.get(id)!==pos).length;
      movement={tick:priorMoves.tick,cpu:priorMoves.cpu,requested:priorMoves.starts.length,resolved};
    }
    priorMoves={tick:Game.time,cpu:elapsed,starts:[...requests].filter(id=>positions.has(id)).map(id=>[id,positions.get(id)])};
  }
  console.log('OBS '+JSON.stringify({t:Game.time,cold,cpu,movement,limit:Game.cpu.limit,bucket:Game.cpu.bucket,chars:JSON.stringify(Memory).length,
    heap:Game.cpu.getHeapStatistics?.().used_heap_size,
    imports:Object.values(m.colonies).reduce((n,c)=>n+(c.tradeFlows?.energyIn||0)+(c.tradeFlows?.groundIn||0),0),
    born:replacements.map(c=>c.memory.role),medianAge:ages[Math.floor(ages.length/2)],refreshed:ages.filter(a=>a<Game.time).length,
    counts,times,poll,jobs,creeps:actors.length,rooms:rooms.length,alerts:Object.keys(m.alerts),harvest:sum(EVENT_HARVEST),build:sum(EVENT_BUILD),
    downtime:rooms.flatMap(r=>r.find(FIND_SOURCES)).filter(s=>s.energy&&!harvest.has(s.id)).length,blocked:harvest.has(s.id),
    delivered:events.filter(e=>e.event===EVENT_TRANSFER&&carriers.has(e.objectId)).reduce((n,e)=>n+e.data.amount,0),
    remote:Object.values(m.colonies).flatMap(c=>c.expansion?.remotes||[]).reduce((n,o)=>n+o.delivered,0),
    progress:rooms.reduce((n,r)=>n+r.controller.progress,0),sequence:m.sequence,seen:Object.keys(m.intel).length,
    age:Math.max(...Object.values(m.intel).map(i=>Game.time-i.lastSeen)),cross:m.intel.W1N1?.lastSeen,
    siege:m.defense?.rooms.W9N6?.reason,hit:events.filter(e=>e.event===EVENT_ATTACK).length,decision:m.claimDecision?.reason||"GCL_CAP",highway:actors.filter(c=>c.room.name.endsWith("N0")).map(c=>c.name),rank:m.claimRanking?.tick===Game.time,
    deferred:m.cpu?.deferred,profile:m.cpu?.profile}));
  cold=false;
};
