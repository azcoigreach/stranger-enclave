'use strict';
let cold=true;
module.exports.loop=function(){
  const m=require('core.memory').initialize(), room=Game.spawns.Home.room;
  const snapshots=require('colony.snapshot'), tasks=require('core.assignments');
  snapshots.begin();
  const colony=snapshots.create(room);
  const record=m.colonies[room.name] ||= {level:4,reason:'TEST'};
  require('economy.budget').update(colony,record);
  const work={assignments:tasks.create(m)}, deliveries=new Map(), targets={};
  const cpu=require('core.cpu'), probe=cpu.probe;
  let probes=0, paths=0;
  cpu.probe=function(kind,caller,...args){
    if(caller==='worker.reachable')probes++;
    if(caller==='local.work' && kind==='tiles')paths++;
    return probe(kind,caller,...args);
  };
  try{
    for(const c of colony.workers){
      for(const method of ['build','repair','pickup','transfer','withdraw','upgradeController']){
        const action=c[method];
        c[method]=function(target,...args){
          targets[c.name]=[method,target.id];
          return action.call(this,target,...args);
        };
      }
      require('economy.worker').run(c,colony,m.block,deliveries,work);
    }
  }finally{cpu.probe=probe;}
  work.assignments.finish();
  const events=room.getEventLog();
  const sum=kind=>events.filter(e=>e.event===kind).reduce((n,e)=>n+e.data.amount,0);
  console.log('OBS '+JSON.stringify({t:Game.time,cold,targets,probes,paths,active:tasks.report().active,
    build:sum(EVENT_BUILD),repair:sum(EVENT_REPAIR),refill:sum(EVENT_TRANSFER),
    progress:room.controller.progress,salvage:Game.creeps.carol.store.energy,alerts:Object.keys(m.alerts)}));
  cold=false;
};
