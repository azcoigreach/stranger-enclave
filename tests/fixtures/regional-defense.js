'use strict';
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
let cold=true;
module.exports.loop=function(){
  if(Game.time===1)setup();
  const start=Game.cpu.getUsed();
  require('bot').loop();
  const cpu=Game.cpu.getUsed()-start,m=Memory.enclave,room=Game.rooms.W8N6;
  const actors=Object.values(Game.creeps),rooms=Object.values(Game.rooms).filter(r=>r.controller?.my);
  const events=rooms.flatMap(r=>r.getEventLog()),local=room.getEventLog();
  const carriers=new Set(actors.filter(c=>['hauler','remoteHauler','distributor'].includes(c.memory.role)).map(c=>c.id));
  const structures=room.find(FIND_MY_STRUCTURES), towers=structures.filter(s=>s.structureType==='tower');
  const s=m.defense?.rooms[room.name],enemies=room.find(FIND_HOSTILE_CREEPS);
  const defenders=actors.filter(c=>c.memory.role==='defender');
  console.log('OBS '+JSON.stringify({t:Game.time,cold,cpu,bucket:Game.cpu.bucket,chars:JSON.stringify(Memory).length,
    rooms:rooms.length,alerts:Object.keys(m.alerts),reason:s?.reason,spent:s?.spent,loss:s?.losses,
    request:s?.request?.sponsor,roster:s?.roster.map(r=>r.name),
    defenders:defenders.map(c=>[c.name,c.room.name,c.hits,c.memory.task,c.pos.x,c.pos.y]),
    foes:enemies.map(c=>[c.name,c.hits]),towers:towers.map(c=>[c.id,c.store.energy]),
    assets:structures.filter(c=>['tower','spawn','storage','terminal','extension'].includes(c.structureType)).map(c=>[c.id,c.hits]),
    damage:local.filter(e=>e.event===EVENT_ATTACK).map(e=>[e.objectId,e.data.targetId,e.data.damage]),
    deaths:local.filter(e=>e.event===EVENT_OBJECT_DESTROYED).map(e=>[e.objectId,e.data.type]),
    fuel:local.filter(e=>e.event===EVENT_TRANSFER&&towers.some(t=>t.id===e.data.targetId)).reduce((n,e)=>n+e.data.amount,0),
    harvest:events.filter(e=>e.event===EVENT_HARVEST).reduce((n,e)=>n+e.data.amount,0),
    delivered:events.filter(e=>e.event===EVENT_TRANSFER&&carriers.has(e.objectId)).reduce((n,e)=>n+e.data.amount,0),
    progress:rooms.reduce((n,r)=>n+r.controller.progress,0)}));
  cold=false;
};
