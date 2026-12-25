'use strict';
let cold = true, previous = new Set();
module.exports.loop = function() {
  const room = Object.values(Game.rooms)[0], actors = Object.values(Game.creeps);
  const sources = room.find(FIND_SOURCES).sort((a,b)=>a.pos.x-b.pos.x);
  if (Game.time === 1) for (const c of actors) {
    c.memory.sourceId = sources[c.name.includes('B') ? 1 : 0].id;
    if (c.memory.role==='hauler') c.memory.task = 'WAIT_MINER_OUTPUT';
    if (c.memory.role==='miner') c.memory.task = 'WAIT_MINING_SLOT';
  }
  const start = Game.cpu.getUsed();
  require('bot').loop();
  const cpu = Game.cpu.getUsed()-start, m = Memory.enclave, rec = m.colonies[room.name];
  const events = room.getEventLog(), live = actors.filter(c=>!c.spawning);
  const carriers = live.filter(c=>c.memory.role==='hauler');
  const sum = type => events.filter(e=>e.event===type).reduce((n,e)=>n+e.data.amount,0);
  const spawned = actors.filter(c=>c.spawning && c.name.endsWith('-'+(m.sequence-1)) &&
    c.name.includes('-'+(Game.time-1)+'-'));
  const access = rec.miningSources[sources[0].id];
  const occupied = live.filter(c=>c.memory.role==='miner' && c.memory.miningSpot &&
    carriers.some(h=>h.pos.getRangeTo(c.memory.miningSpot.x,c.memory.miningSpot.y)===0)).length;
  const occupant = live.find(c=>c.pos.x===10 && c.pos.y===30);
  console.log('OBS '+JSON.stringify({t:Game.time,cpu,cold,chars:JSON.stringify(Memory).length,
    alerts:Object.keys(m.alerts),occupied,action:access.stations?.[0]?.action,blocked:access.blockedTicks,
    harvester:events.filter(e=>e.event===EVENT_HARVEST).map(e=>e.objectId),
    harvest:sum(EVENT_HARVEST),build:sum(EVENT_BUILD),
    delivered:events.filter(e=>e.event===EVENT_TRANSFER && (previous.has(e.objectId) || carriers.some(c=>c.id===e.objectId)))
      .reduce((n,e)=>n+e.data.amount,0),
    bySource:sources.map(s=>events.filter(e=>e.event===EVENT_HARVEST && e.data.targetId===s.id)
      .reduce((n,e)=>n+e.data.amount,0)),
    progress:room.controller.progress,level:room.controller.level,
    structures:room.find(FIND_MY_STRUCTURES).map(s=>s.structureType),
    tile:occupant?.memory.role,miner:live.filter(c=>c.memory.role==='miner').map(c=>[c.name,c.pos.x,c.pos.y,c.memory.task,c.id]),
    sources:sources.map(s=>[s.energy,s.ticksToRegeneration]),
    waiting:carriers.filter(c=>c.memory.task==='WAIT_MINER_OUTPUT').length,
    loaded:carriers.filter(c=>c.store.energy>0).length,haulers:carriers.length,
    spawn:spawned.map(c=>[c.memory.role,c.body.reduce((n,p)=>n+BODYPART_COST[p.type],0)]),
    reason:rec.reason,staff:rec.staffing}));
  previous=new Set(carriers.map(c=>c.id));
  cold = false;
};
