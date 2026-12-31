'use strict';

const cpu = require('core.cpu');
const tasks = require('core.assignments');
const config = require('core.config');
const memorySystem = require('core.memory');
const runtime = require('core.runtime');
const territory = require('territory.policy');
const snapshot = require('colony.snapshot');
const spawning = require('economy.spawn');
const workers = require('economy.worker');
const defense = require('defense.basic');
const planning = require('planning.bootstrap');
const layout = require('planning.layout');
const reporting = require('reporting.console');
const observation = require('reporting.observation');
const economyMetrics = require('economy.metrics');
const controllerTraffic = require('movement.controller');
const intel = require('territory.intel');
const travelers = require('operations.roles');
const operations = require('operations.remote');
const campaign = require('operations.campaign');
const budget = require('economy.budget');
const links = require('economy.links');
const envelope = require('planning.envelope');
const migration = require('planning.migration');

/** Tick entry point. Critical work runs for every visible owned in-block room before
 * optional planning. Each system/worker is fault-isolated; game objects stay tick-local.
 */
module.exports.loop = function loop() {
  runtime.startup();
  reporting.install();
  /** @type {BotMemory} */
  let memory;
  try { memory = memorySystem.initialize(); } catch (error) {
    // Memory may have an unknown schema: do not write into it just to report failure.
    if (Game.time % config.intervals.report === 0) console.log(`[enclave:init] ${String(error)}`);
    return;
  }
  const rooms = Object.values(Game.rooms).sort((a, b) => a.name.localeCompare(b.name));
  cpu.begin(memory, rooms.filter(r => r.controller?.my).length);
  /** @type {ColonySnapshot[]} */
  const colonies = [];
  const actors = snapshot.begin();
  const ordered = actors.slice().sort((a,b)=>a.name.localeCompare(b.name));
  for (const room of rooms) {
    if (!territory.operational(room.name, memory.block)) continue;
    runtime.guard(memory, `observe:${room.name}`, () => {
      const controller = room.controller;
      intel.observe(room, memory);
      if (controller && controller.my && territory.contains(room.name,memory.block)) {
        const rec=memory.colonies[room.name];
        if(rec?.spawnRefill)require('economy.investment').reconcileRefill(rec,room);
        colonies.push(snapshot.create(room));
      }
    });
  }
  const deliveries = new Map(), evacuated=new Set();
  for(const colony of colonies)if(colony.hostiles.length)
    runtime.guard(memory,'defense-supply:'+colony.room.name,()=>require('defense.supply').run(colony,memory,deliveries,evacuated));
  runtime.guard(memory, 'defense-dispatch', () => require('defense.dispatch').update(colonies,memory));
  for(const colony of colonies)runtime.guard(memory, `defense:${colony.room.name}`,()=>defense.run(colony));
  if(memory.survey)runtime.guard(memory,'survey-leases',()=>require('operations.survey').clean(memory));

  for(const creep of ordered) {
    runtime.guard(memory, `evacuation:${creep.name}`,()=>{if(!evacuated.has(creep.name)&&require('defense.civilian').run(creep,memory)){evacuated.add(creep.name);require('movement.yield').hold(creep);}});
  }
  // Rehydrate existing claims before workers compete. Otherwise the first
  // participating worker creates the coordinator shared by the whole tick.
  const work = {evacuated, assignments:memory.assignments && Object.keys(memory.assignments.jobs).length
    ? tasks.create(memory, evacuated) : undefined};
  for(const creep of ordered){
    if(creep.memory.role==='spawnGuard'){
      runtime.guard(memory, `spawn-guard:${creep.name}`,()=>require('defense.guard').run(creep,memory,work));
      require('movement.yield').hold(creep);
      continue;
    }
    if(creep.memory.role!=='defender')continue;
    runtime.guard(memory, `defender:${creep.name}`,()=>require('defense.roles').run(creep,memory,work));
    require('movement.yield').hold(creep);
  }
  runtime.guard(memory,'keeper-outpost',()=>require('operations.keeper').update(memory));
  for(const c of actors)if(c.memory.role?.startsWith('keeper'))
    runtime.guard(memory,'keeper:'+c.name,()=>require('operations.keeper').run(c,memory));
  runtime.guard(memory,'economic-passage',()=>require('operations.passage').update(memory));
  for(const c of actors)if(c.memory.passageReturn){
    const home=c.memory.home;
    if(!home||c.room.name===home)delete c.memory.passageReturn;
    else if(!evacuated.has(c.name))runtime.guard(memory,'passage-return:'+c.name,()=>require('movement.remote').travel(c,home,memory));
  }
  runtime.guard(memory,'claim-funding',()=>require('expansion.mission').update(memory));
  runtime.guard(memory,'campaign',()=>campaign.update(memory));
  runtime.guard(memory,'observers',()=>require('operations.observer').run(memory,colonies));
  runtime.guard(memory,'campaign-salvage',()=>require('operations.salvage').update(memory));
  runtime.guard(memory,'child-bootstrap',()=>require('expansion.bootstrap').update(memory));
  runtime.guard(memory,'controller-pressure',()=>require('operations.pressure').update(memory));
  for(const c of actors)if(!evacuated.has(c.name)&&['pioneer','supply'].includes(c.memory.role||''))
    runtime.guard(memory,'support:'+c.name,()=>require('expansion.bootstrap').run(c,memory,deliveries));
  for(const c of actors)if(!evacuated.has(c.name)&&c.memory.role==='reliefWorker')
    runtime.guard(memory,'relief:'+c.name,()=>require('colony.relief').run(c,memory));
  for(const c of actors)if(!evacuated.has(c.name)&&c.memory.role==='claimer')
    runtime.guard(memory,'claim:'+c.name,()=>require('expansion.mission').run(c,memory));
  // Home transfers from support and relief have settled. Index this roster
  // only for the pre-spawn queries that cannot see later arrivals.
  snapshot.indexHomes(actors);

  for (const colony of colonies) {
    const name = colony.room.name;
    const previous = memory.colonies[name];
    const record = memory.colonies[name] = {
      ...previous, lastSeen: Game.time, level: colony.controller.level,
      energy: colony.room.energyAvailable, capacity: colony.room.energyCapacityAvailable,
      workers: colony.workers.length, desired: 0, reason: 'TICK_STARTED',
    };
    runtime.guard(memory, `layout:${name}`, () => layout.observe(colony, record));
    runtime.guard(memory, `economy-metrics:${name}`, () => economyMetrics.record(colony, record));
    if(record.independence && (record.independence.importNeedPerTick===undefined || cpu.slot('childIncome',name)))
      runtime.guard(memory,'child-income:'+name,()=>require('expansion.bootstrap').supportNeeds(colony,record));
    runtime.guard(memory, `budget:${name}`, () => budget.update(colony,record));
    runtime.guard(memory, 'growth:'+name, () => require('economy.growth').update(colony,record,memory));
    runtime.guard(memory, `links:${name}`, () => links.run(colony,record));
    runtime.guard(memory, `spawn:${name}`, () => spawning.run(colony, memory, record));
    colony.workers=colony.workers.filter(c=>!evacuated.has(c.name)&&memory.passage?.worker!==c.name);
    runtime.guard(memory, `mining-access:${name}`, () => require('economy.mining').prepare(colony,record,work.assignments));
    runtime.guard(memory, `controller-traffic:${name}`, () => controllerTraffic.run(colony, memory.block, deliveries));
    for (const creep of colony.workers) {
      runtime.guard(memory, `worker:${creep.name}`, () => workers.run(creep, colony, memory.block, deliveries, work));
      // An idle or interrupted worker cannot block a later carrier this tick.
      work.assignments?.end(creep.name,'PREEMPTED');
    }
    runtime.guard(memory, `sign:${name}`, () => require('reporting.signs').owned(colony, record));
  }
  // The engine can expose new spawns this tick. Rebuild before crew and
  // industry reconciliation so reservations include newly accepted bodies.
  const afterSpawning = Object.values(Game.creeps);
  snapshot.indexHomes(afterSpawning);
  // Reserve approved crews before allocating or dispatching optional regional deliveries.
  for(const colony of colonies)runtime.guard(memory,`operations:${colony.room.name}`,()=>
    operations.update(colony,memory,memory.colonies[colony.room.name],deliveries));
  const schedule=cpu.scheduler(memory);
  const refresh=cpu.changes(memory,colonies);
  let regionalSupply = false;
  schedule.periodic('regional',undefined,()=>runtime.guard(memory,'regional-supply',()=>{
    regionalSupply=!!require('economy.growth').assign(colonies,memory,deliveries);
  }),refresh);

  for (const colony of colonies) {
    runtime.guard(memory, 'industry:' + colony.room.name, () =>
      require('industry.local').run(colony,memory.colonies[colony.room.name],memory,evacuated));
  }
  for(const creep of actors)if(!evacuated.has(creep.name)&&creep.memory.role==='reliefCarrier')
    runtime.guard(memory,'ground-supply:'+creep.name,()=>require('colony.relief').haul(creep,memory,deliveries));
  runtime.guard(memory, 'industry-terminals', () => require('industry.terminal').run(colonies,memory,deliveries));
  runtime.guard(memory,'industry-market',()=>require('industry.market').run(colonies,memory,deliveries,schedule));
  for (const colony of colonies) {
    runtime.guard(memory, 'industry-haul:' + colony.room.name, () =>
      require('industry.local').haul(colony,memory.colonies[colony.room.name],memory,evacuated,deliveries));
    runtime.guard(memory, "site-access:" + colony.room.name, () => require("movement.yield").clearSites(colony));
  }
  /** @type {Record<string,Record<string,number>>} */ const crewCpu = {};
  const sampleCrew = Game.time % observation.SAMPLE_INTERVAL === 0;
  for (const creep of ordered) {
    if(evacuated.has(creep.name))continue;
    if(campaign.orphaned(creep,memory)){
      runtime.guard(memory,'campaign-return:'+creep.name,()=>require('movement.remote').recall(creep,memory));
      continue;
    }
    if (!['scout','remoteMiner','remoteHauler','reserver'].includes(creep.memory.role || '')) continue;
    const {role, home, sourceId} = creep.memory;
    const timed = sampleCrew && home && sourceId && (role === 'remoteHauler' || role === 'remoteMiner');
    const start = timed ? Game.cpu.getUsed() : 0;
    runtime.guard(memory, `traveler:${creep.name}`, () => travelers.run(creep,memory,deliveries,work));
    work.assignments?.end(creep.name,'PREEMPTED');
    if (timed) {
      const roomCpu = crewCpu[home] ||= {};
      roomCpu[sourceId] = (roomCpu[sourceId] || 0) + Game.cpu.getUsed() - start;
    }
  }
  work.assignments?.finish();
  schedule.late();
  const spawns = colonies.reduce((sum, colony) => sum + colony.spawns.length, 0);
  if (!spawns) runtime.alert(memory, 'no-spawn', 'NO_SPAWN: bootstrap support is unavailable; setup/respawn is required if extinct');
  for (const colony of colonies) {
    const name = colony.room.name, record = memory.colonies[name];
    if (record.perimeterMigration && record.perimeterMigration.phase !== 'COMPLETE') {
      if (!schedule('migration:'+name, allowed =>
        runtime.guard(memory, 'perimeter-migration:'+name, () => migration.run(colony,record,allowed))))
        record.perimeterMigration.reason='WAIT_CPU';
      continue;
    }
    schedule('envelope:'+name, allowed => runtime.guard(memory, 'envelope:'+name, () => envelope.run(colony,record,allowed)));
    if (schedule.periodic('planning',name,allowed =>
      runtime.guard(memory,'planning:'+name,()=>planning.run(colony,record,allowed)))===false)record.planning='DEFERRED_CPU';
  }
  const rerank=!memory.claimRanking ? 'INITIAL' : memory.claimRanking.tick < (memory.cpu?.last?.ranking ?? 0)
    ? 'ROUTE_OPENED' : refresh;
  schedule.periodic('ranking',undefined,()=>runtime.guard(memory,'claim-ranking',()=>
    require('expansion.ranking').update(memory)),rerank);
  schedule.reporting();
  runtime.guard(memory, 'reporting', () => reporting.record(memory));
  runtime.guard(memory, 'pixels', () => require('economy.pixels').run(memory, colonies));
  runtime.guard(memory, 'economy-observation', () =>
    observation.record(colonies, memory, regionalSupply || memory.claimRanking?.tick === Game.time, crewCpu, deliveries));
  schedule.cosmetics();
  // Rotate the first room so a narrow allowance cannot favor the same overlay.
  for(let i=0;i<colonies.length;i++){
    const colony=colonies[(Game.time+i)%colonies.length];
    const name=colony.room.name;
    schedule.visual(name,(allowed,offset)=>{
      /** @type {number|undefined} */
      let next;
      runtime.guard(memory,'visual:'+name,()=>{
        next=require('planning.visual').draw(colony,memory.colonies[name],allowed,offset);
      });
      return next;
    });
  }
  cpu.finish(memory, actors.length, afterSpawning.length);
};
