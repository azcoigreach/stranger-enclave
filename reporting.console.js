'use strict';

const territory = require('territory.policy');
const config = require('core.config');
const observation = require('reporting.observation');
const economyReport = observation.report;

/** Console functions read current Memory at call time, surviving reloads without stale captures. */
function status() {
  const memory = Memory.enclave;
  if (!memory) return { reason: 'NOT_INITIALIZED' };
  const samples = memory.samples.map(s => s.cpu).sort((a, b) => a - b);
  const observed = economyReport();
  return {
    policy:require('economy.policy').summary(memory),
    economy:observed && {from:observed.from, to:observed.to, ...observed.block, performance:observed.performance},
    tick: Game.time, schema: memory.version, home: memory.home, block: memory.block,
    colonies: Object.keys(memory.colonies).length, cpuBucket: Game.cpu.bucket,
    pixels: { ...memory.pixels, enabled: memory.pixels?.enabled ?? false, generated: memory.pixels?.generated ?? 0 },
    cpu: samples.length ? {
      average: samples.reduce((sum, n) => sum + n, 0) / samples.length,
      p95: samples[Math.ceil(samples.length * 0.95) - 1], peak: samples[samples.length - 1],
      windowTicks: samples.length,
    } : null,
    passage:memory.passage,lastPassage:memory.lastPassage,
    campaign:memory.campaign, lastPressure:memory.lastPressureCampaign?.pressure,
    growth:Object.keys(memory.colonies).filter(n=>Game.rooms[n]?.controller?.my).reduce((sum,n)=>{
      const g=memory.colonies[n].growth;
      if(g){
        sum.rooms++;sum.local+=g.local;sum.remoteNet+=g.remoteNet;sum.spending+=g.spending;
        sum.importNeed+=g.importNeed;sum.exportable+=g.exportable;
      }
      return sum;
    },{rooms:0,local:0,remoteNet:0,spending:0,importNeed:0,exportable:0}),
    market:memory.market,
    claimMission:memory.claimMission, claimDecision:memory.claimDecision, defense:memory.defense, alerts: memory.alerts,
  };
}

/** @param {string} name */
function roomReport(name) {
  const memory = Memory.enclave;
  const record = memory && memory.colonies[name];
  const defense=memory?.defense?.rooms[name];
  return record ? { room: name, defense, ...record, policy:require('economy.policy').roomPolicy(name,memory), production:observation.roomReport(name), observationAge: Game.time - record.lastSeen } : { room: name, defense, reason: defense ? 'DEFENDED_REMOTE' : 'UNKNOWN_ROOM' };
}

function territoryReport() {
  const memory = Memory.enclave;
  if (!memory) return { reason: 'NOT_INITIALIZED' };
  return {
    keeper:memory.keeper,
    total: 81, claimRanking:memory.claimRanking,
    rooms: territory.rooms(memory.block).map(name => ({
      name, ...(memory.intel[name] || { kind: 'unknown' }),
      npcState:memory.intel[name]?.npcState?require('territory.npc').read(memory.intel[name]):undefined,
      observationAge: memory.intel[name] ? Game.time - memory.intel[name].lastSeen : null,
      visible: Boolean(Game.rooms[name]),
    })),
  };
}

/** @param {string} name */
function explain(name) {
  const creep = Game.creeps[name];
  return creep ? { creep: name, ...creep.memory } : roomReport(name);
}


/** On-demand snapshot. No path searches, stored history or logging.
 * @param {string} [name] */
function defenseReport(name){
  const m=Memory.enclave,rooms=m?.defense?.rooms||{};
  const reports=(name?[name]:Object.keys(rooms).sort()).map(room=>{
    const s=rooms[room];
    if(!s)return {room,reason:'NO_INCIDENT'};
    const info=m?.intel[room];
    const {progress,shots, ...summary}=s;
    const delays=Object.keys(progress||{}).filter(id=>progress?.[id].phase==='stalled');
    if(delays.length){
      delete summary.eta;
      summary.arrivals={...summary.arrivals};
      for(const id of delays)delete summary.arrivals[id];
    }
    return {room,...summary,duration:(s.mode==='clear'?s.lastClear||s.lastThreat:Game.time)-s.since,
      observed:info?.lastSeen,hostiles:info?.hostiles,
      timeToDamage:s.firstDamage===undefined?undefined:s.firstDamage-s.since,
      proposals:(s.requests??(s.request?[s.request]:[])).map(req=>{
        const sponsor=req.sponsor||'',reason=s.rejected?.[sponsor];
        return {sponsor,reason,phase:reason?'requested':'funded',energy:require('defense.threat').cost(req.body),
          spawnTicks:req.body.length*CREEP_SPAWN_TIME,eta:reason?undefined:req.eta,
          stageTicks:!reason&&s.eta!==undefined&&req.eta!==undefined?Math.max(0,s.eta-req.eta):undefined};
      }),
      responders:[...new Set([...s.assigned,...Object.keys(s.progress||{})])].map(id=>{
        const c=Game.creeps[id],p=s.progress?.[id];
        return {name:id,room:c?.room.name,task:c?.memory.task,eta:p?.phase==='stalled'?undefined:s.arrivals?.[id],
          phase:p?.phase||(!c||c.spawning?'spawning':c.room.name===room?'onStation':'traveling'),
          expectedAt:p?.expectedAt,arrivedAt:p?.arrivedAt,retryAt:p?.retryAt,
          state:c?.spawning||!c?'pending':c.room.name===room?'local':'traveling'};
      }),next:s.mode==='clear'?'NEW_CONTACT':Game.time+1};
  });
  // Detach every nested Memory field, including future incident and intel fields.
  return /** @type {typeof reports} */ (JSON.parse(JSON.stringify(reports)));
}
function install() {
  global.assignmentReport = require('core.assignments').report;
  global.defenseReport=defenseReport;
  global.cpuReport = require('core.cpu').report;
  global.scoutReport = require('reporting.survey').report;
  global.economyReport = economyReport;
  global.approvePerimeter = require('planning.migration').approve;
  global.status = status;
  global.roomReport = roomReport;
  global.territoryReport = territoryReport;
  global.explain = explain;
}

/** Owns the bounded 100-tick CPU sample window. Called after all scheduled work.
 * @param {BotMemory} memory
 */
function record(memory) {
  memory.samples.push({ tick: Game.time, cpu: Game.cpu.getUsed(), bucket: Game.cpu.bucket });
  if (memory.samples.length > config.cpuSampleWindow) memory.samples.splice(0, memory.samples.length - config.cpuSampleWindow);
  if (Game.time % config.intervals.report === 0) {
    const colonies = Object.entries(memory.colonies).map(([name, room]) =>
      `${name} RCL${room.level} ${room.workers}${room.desired === undefined ? '' : '/' + room.desired} creeps ${room.energy}/${room.capacity} energy ${room.reason}`);
    console.log(`[enclave] ${colonies.join(' | ') || 'No owned colonies in configured block'}`);
  }
}

module.exports = { defenseReport, economyReport, install, record, status, roomReport, territoryReport, explain };
