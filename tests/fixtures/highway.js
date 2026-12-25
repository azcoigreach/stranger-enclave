'use strict';
// Run the full tick sequence, correcting the seed helper’s default worker homes.
let cold=true;
module.exports.loop=function(){
  if(Game.time===1)for(const c of Object.values(Game.creeps))c.memory.home=c.room.name;
  // Separate intervention test. Restore an orphaned supply carrier on the highway
  // after the requested VM reset, leaving its actual position untouched.
  if('SCENARIO_VARIANT'==='recall'&&Game.time===71){
    Game.creeps.survey.memory={role:'supply',missionId:'canceled',home:Memory.enclave.home};
  }
  const start=Game.cpu.getUsed();
  require('bot').loop();
  const cpu=Game.cpu.getUsed()-start,m=Memory.enclave;
  const scouts=Object.values(Game.creeps).filter(c=>c.memory.role==='scout');
  console.log('OBS '+JSON.stringify({t:Game.time,cold,cpu,chars:JSON.stringify(Memory).length,limit:Game.cpu.limit,gcl:Game.gcl.level,
    actor:[Game.creeps.survey?.room.name,Game.creeps.survey?.pos.x,Game.creeps.survey?.pos.y,Game.creeps.survey?.memory.task],
    seen:Object.keys(m.intel),loops:m.survey?.loops||0,edges:m.survey?.edges,alerts:Object.keys(m.alerts),
    scouts:scouts.map(c=>[c.name,c.room.name,c.pos.x,c.pos.y,c.memory.task,c.memory.moveReason]),
    outsideEvents:Object.values(Game.rooms).filter(r=>r.name!==m.home).flatMap(r=>r.getEventLog()
      .filter(e=>[EVENT_ATTACK,EVENT_HARVEST,EVENT_BUILD].includes(e.event)).map(e=>e.event)),
    colonies:Object.keys(m.colonies),sites:Object.values(Game.constructionSites).map(s=>s.pos.roomName),
    operations:[m.claimMission,m.campaign,m.keeper,m.passage,m.colonies[m.home]?.expansion?.remotes?.length].filter(Boolean).length}));
  cold=false;
};
