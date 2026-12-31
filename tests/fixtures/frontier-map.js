'use strict';
// Drive real survey, intent processing and scout replacements. Fixed local workers
// harvest and refill their spawn. Count only resolved transfers from room events.
module.exports.loop=function(){
  const m=require('core.memory').initialize(),survey=require('operations.survey');
  const cold=!global.frontierStarted;global.frontierStarted=true;
  const actors=require('colony.snapshot').begin();
  if(!Memory.ready){
    for(const c of actors)c.memory.home=c.room.name;
    Memory.ready=true;
  }
  const seen=Object.keys(Game.rooms).sort(),homes=[],born=[];
  let delivered=0;
  for(const n of seen){
    const r=Game.rooms[n];
    require('territory.intel').observe(r,m);
    if(!r.controller?.my)continue;
    homes.push(n);
    for(const event of r.getEventLog())if(event.event===EVENT_TRANSFER)delivered+=event.data.amount;
    m.colonies[n]||={level:4,expansion:{reason:'ACTIVE',resurvey:[]}};
    m.colonies[n].lastSeen=Game.time;
  }
  for(const n of homes){
    const room=Game.rooms[n],snap=require('colony.snapshot').create(room);
    const spawn=snap.spawns[0];
    for(const c of snap.workers){
      if(c.store.energy&&spawn.store.getFreeCapacity(RESOURCE_ENERGY))c.transfer(spawn,RESOURCE_ENERGY);
      else if(c.store.getFreeCapacity())c.harvest(room.find(FIND_SOURCES)[0]);
    }
    const req=require('operations.remote').request(snap,m,m.colonies[n]);
    if(req?.role!=='scout'||spawn.spawning)continue;
    const name='survey-'+n+'-'+Game.time;
    if(spawn.spawnCreep(req.body,name,{memory:{home:n,role:'scout'}})===OK){
      survey.accepted(m,name,n);born.push(name);
    }
  }
  const scouts=actors.filter(c=>c.memory.role==='scout');
  for(const c of scouts)require('operations.scout').run(c,m);
  console.log('OBS '+JSON.stringify({t:Game.time,cold,seen,born,homes:homes.length,delivered,
    bytes:JSON.stringify(Memory).length,loops:m.survey?.loops||0,
    scouts:scouts.map(c=>[c.name,c.room.name,c.memory.targetRoom,c.ticksToLive])}));
};
