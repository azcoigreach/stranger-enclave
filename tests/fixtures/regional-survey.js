'use strict';
// Use the native scout movement, spawn request and admission ranking. Other spawn demand is held constant.
module.exports.loop=function(){
  const m=require('core.memory').initialize();
  const variant='SCENARIO_VARIANT';
  if(!Memory.scenario){
    m.home='W7N6';
    m.campaign={home:m.home,room:'W7N7',recon:'W7N7',phase:'survey'};
    m.intel.W7N7={owner:'SCENARIO_VARIANT'==='interrupted'?undefined:'Opponent',kind:'controller',lastSeen:-3000};
    if(['split','stranded','corner-recovery'].includes(variant))delete m.campaign;
    for(const c of Object.values(Game.creeps))if(c.name.startsWith('local-'))c.memory.home=c.room.name;
    if(variant==='corner-recovery'){
      // Restore the approach history just before the resolved inward step at (1,48).
      const c=Game.creeps.survey,goal='W7N5';
      require('operations.survey').claim(c,m,goal,'routine');
      c.memory.moveGoal={roomName:goal,tick:Game.time-1};
      c.memory.surveyTrack={room:m.home,x:1,y:49,previousTile:48*50+1,reversals:2,outbound:goal,
        goal,next:goal,crossings:[],moved:0,best:0,advanced:0};
    }
    Memory.scenario=true;
  }
  const started=Game.cpu.getUsed(),born=[],opportunities=[],seen=[];
  for(const room of Object.values(Game.rooms)){
    if(!require('territory.policy').contains(room.name,m.block))continue;
    require('territory.intel').observe(room,m);
    seen.push(room.name);
  }
  const rooms=Object.values(Game.rooms).filter(r=>r.controller?.my).sort((a,b)=>a.name.localeCompare(b.name));
  for(const room of rooms)m.colonies[room.name]||={lastSeen:Game.time,level:4,expansion:{reason:'ACTIVE',resurvey:[]}};
  m.colonies[m.home].expansion.resurvey=['W8N7'];
  if('SCENARIO_VARIANT'==='interrupted'){
    const stale=!m.intel.W7N5||Game.time-m.intel.W7N5.lastSeen>500;
    m.colonies[m.home].expansion.remotes=[{room:'W7N5',delivered:1000,reason:stale?'STALE_INTEL':'ACTIVE'}];
  }
  let staffing;
  if(variant==='campaign-capacity'){
    const survey=require('operations.survey');
    if(Game.time===1){
      for(const c of Object.values(Game.creeps))if(c.name.startsWith('routine-'))c.memory.home=c.room.name;
      survey.claim(Game.creeps.survey,m,m.campaign.recon,'campaign');
    }
    staffing={probe:m.survey.leases[m.campaign.recon]?.scout,
      routine:survey.schedule(m).slots.filter(s=>!s.campaign).map(s=>s.home)};
  }
  for(const room of rooms){
    const c=require('colony.snapshot').create(room),rec=m.colonies[room.name];rec.lastSeen=Game.time;
    if(Game.time%100===0){
      for(const row of require('operations.ranking').survey(c,m,[])?.ranking||[])if(row.reason==='ELIGIBLE')opportunities.push(row.sourceId);
    }
    const req=require('operations.remote').request(c,m,rec);
    const spawn=c.spawns[0];if(req?.role!=='scout'||!spawn||spawn.spawning)continue;
    const name='survey-'+room.name+'-'+Game.time,opts={memory:{home:room.name,role:'scout',targetRoom:req.targetRoom,scoutSince:Game.time}};
    if(spawn.spawnCreep(req.body,name,opts)===OK){
      born.push(name);
      if(m.survey)require('operations.survey').accepted(m,name,room.name,req.targetRoom);
    }
  }
  const scouts=Object.values(Game.creeps).filter(c=>c.memory.role==='scout');
  for(const c of scouts)require('operations.scout').run(c,m);
  const cpu=Game.cpu.getUsed()-started;
  console.log('OBS '+JSON.stringify({t:Game.time,seen,born,opportunities,cpu,bytes:JSON.stringify(Memory).length,
    staffing,
    ...(variant==='corner-recovery'?{edges:m.survey.edges,privateEdges:Game.creeps.survey.memory.scoutBlockedExits,loops:m.survey.loops}:{}),
    ...(variant==='campaign-danger'?{strikes:m.survey?.campaignDanger?.strikes||0,unsafeUntil:m.intel.W7N7?.unsafeUntil}:{}),
    ...(variant==='stranded'?{stranded:Game.creeps.survey?.memory.surveyStrandedSince,owned:rooms.map(r=>r.name)}:{}),
    busy:Object.values(Game.spawns).filter(s=>s.spawning).length,scouts:scouts.map(c=>[c.name,c.room.name,c.pos.x,c.pos.y,c.memory.targetRoom,c.memory.task,c.ticksToLive])}));
};
