'use strict';
let cold=true;
module.exports.loop=function(){
  const start=Game.cpu.getUsed(),m=require('core.memory').initialize();
  const {arrival,dist,worker}=Game.creeps,room=dist.room;
  const record=m.colonies[room.name]||={links:{hub:{x:38,y:13},controller:{x:37,y:30}}};
  arrival.memory.targetRoom='W6N6';
  record.expansion={remotes:[{room:'W6N6',sourceId:arrival.memory.sourceId,reason:'ACTIVE'}]};
  const snap=require('colony.snapshot');
  snap.begin();
  const colony=snap.create(room),reservations=new Map(),links=require('economy.links');
  const {controller,hub}=links.network(colony);
  // Replay the congested first steps on a fixed outbound corridor. The remote
  // destination and downstream queue are scripted, local actions resolve normally.
  const depart=()=>{
    if(Game.time>12)Game.creeps.industry.move(BOTTOM);
    const routes=require('territory.routes'),find=routes.find;
    try {
      routes.find=()=>[{room:'W6N6',exit:RIGHT}];
      for(const c of [Game.creeps.out0,Game.creeps.out1,Game.creeps.out2]){
        if(!c.pos.inRangeTo(room.storage,1)){
          if(c.pos.x<46)c.move(c.pos.y<13?TOP_RIGHT:BOTTOM_RIGHT);
          continue;
        }
        c.memory.task='REMOTE_TRAVEL';
        require('movement.remote').travel(c,'W6N6',m);
      }
    } finally {routes.find=find;}
  };
  const receive=()=>{
    if(arrival.store.energy)require('operations.roles').run(arrival,m,reservations);
    require('economy.hauler').run(dist,colony,m.block,reservations);
  };
  for(const run of 'SCENARIO_VARIANT'==='reverse'?[depart,receive]:[receive,depart])run();
  links.run(colony,record);
  if(worker.store.energy)worker.upgradeController(room.controller);
  else worker.withdraw(controller,RESOURCE_ENERGY);
  const delivered=room.getEventLog().filter(e=>e.event===EVENT_TRANSFER&&e.data.targetId===room.storage.id)
    .reduce((n,e)=>n+e.data.amount,0);
  console.log('OBS '+JSON.stringify({t:Game.time,cold,delivered,progress:room.controller.progress,
    hub:hub.store.energy,link:controller.store.energy,bank:room.storage.store.energy,
    positions:['out0','out1','out2','arrival','dist'].map(k=>{const c=Game.creeps[k];return [c.pos.x,c.pos.y,c.memory.moveReason,c.memory.lastMove,c.store.energy];}),
    cpu:Game.cpu.getUsed()-start}));
  cold=false;
};
