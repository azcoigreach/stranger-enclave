'use strict';

module.exports.loop=function () {
  const target='W5N6', other='W8N6', walled='W6N6';
  if (!Memory.seeded) {
    const bot=require('core.memory').initialize();
    bot.intel[target]={kind:'controller',lastSeen:-1000,owner:'Opponent'};
    Game.creeps.survey.memory.targetRoom=other;
    Game.creeps.survey.memory.scoutSince=Game.time;
    Memory.seeded=true;
  }
  require('bot').loop();
  const m=Memory.enclave, scout=Game.creeps.survey || Object.values(Game.creeps).find(c=>c.memory.role==='scout'), room=Game.rooms[walled];
  const walls=room?.find(FIND_STRUCTURES).filter(s=>s.structureType===STRUCTURE_WALL);
  console.log('OBS '+JSON.stringify({t:Game.time,scoutRooms:Object.values(Game.creeps).filter(c=>c.memory.role==='scout').map(c=>c.room.name),scout:scout?.pos,task:scout?.memory.task,
    surveyed:m.intel[other]?.lastSeen,wallCount:walls?.length,
    goals:m.intel[walled]?.wallAccess?.blocked.map(g=>g.id), job:m.passage?.reason,spent:m.passage?.spent,
    last:m.lastPassage?.reason,opened:m.lastPassage?.opened,finished:m.lastPassage?.finished,
    totalSpent:m.lastPassage?.spent, otherWallsIntact:walls?.filter(s=>s.pos.y!==25).every(s=>s.hits===2500000),
    beyond:m.intel[target]?.lastSeen,wall:walls?.find(s=>s.pos.y===25)?.hits,
    alerts:m.alerts}));
};
