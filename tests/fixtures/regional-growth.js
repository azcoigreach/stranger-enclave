'use strict';
let generation;
module.exports.loop=function(){
  const footprint = 'SCENARIO_VARIANT' === 'footprint';
  const mem=require('core.memory').initialize(), home='W7N6';
  const [middle,edge,mine] = footprint ? ['W8N6','W8N7','W7N7'] : ['W6N6','W6N5','W7N5'];
  if(!Memory.seeded){
    Memory.seeded=true;
    // The mature sponsor was the first colony in this established multi-room scenario.
    mem.home=home;
    const source=Game.rooms[mine].find(FIND_SOURCES)[0];
    for(const name of ['collector','producer'])Object.assign(Game.creeps[name].memory,{targetRoom:mine,sourceId:source.id,home});
    for(const name of ['inside-courier','inside-builder'])Game.creeps[name].memory.home=middle;
    Game.creeps['edge-builder'].memory.home=edge;
    if(footprint) for(const c of Object.values(Game.creeps)) {
      if(c.name.startsWith('census-')) c.memory.home=c.room.name;
    }
    mem.colonies[home]={expansion:{reason:'ACTIVE',remotes:[{room:mine,sourceId:source.id,travel:50,carry:22,reserve:true,
      grossIncome:10,checked:0,delivered:0,spawnEnergy:0,reason:'ACTIVE'}]}};
  }
  if(!generation)generation=Memory.generations=(Memory.generations||0)+1;
  require('bot').loop();
  const compare = footprint || 'SCENARIO_VARIANT' === 'observation';
  if(compare){
    const meter=Memory.fixtureMeter ||= {ticks:0,cpu:0,peak:0,busy:0,capacity:0};
    const spawns=Object.values(Game.spawns),cpu=Game.cpu.getUsed();
    meter.ticks++;meter.cpu+=cpu;meter.peak=Math.max(meter.peak,cpu);
    // Record source extraction independently of the bot's settled home deliveries.
    for(const remote of Object.values(Game.rooms).filter(r=>!r.controller?.my)){
      const sources=new Set(remote.find(FIND_SOURCES).map(s=>s.id));
      for(const event of remote.getEventLog())if(event.event===EVENT_HARVEST && sources.has(event.data.targetId))
        meter.remoteHarvest=(meter.remoteHarvest || 0)+event.data.amount;
    }
    meter.capacity+=spawns.length;meter.busy+=spawns.filter(s=>s.spawning).length;
  }
  const sponsor = mem.colonies[home];
  const op=sponsor.expansion.remotes[0], mission=mem.claimMission;
  if (footprint && op && op.spawnEnergy !== (Memory.lastMineSpend || 0)) {
    const cost = op.spawnEnergy - (Memory.lastMineSpend || 0);
    (Memory.mineBirths ||= []).push({tick:Game.time, cost, decision:sponsor.reason,
      reservationRemaining:Math.max(0,(mem.intel[mine]?.reservationUntil || 0)-Game.time)});
    Memory.lastMineSpend = op.spawnEnergy;
  }
  if(Game.time%25)return;
  const mineBirths = Memory.mineBirths;
  delete Memory.mineBirths;
  const names=footprint ? Object.keys(Game.rooms).filter(n=>Game.rooms[n].controller?.my).sort() : [home,middle,edge];
  // Sample the optional shadow query after the bot turn. Keep fixture results
  // outside bot Memory and fail if reports change even one serialized field.
  let policy;
  if (footprint && Game.time%100===0 && require('core.config').growthRemoteObjectives) {
    const model=require('economy.policy'), before=JSON.stringify(Memory);
    const start=Game.cpu.getUsed(), region=model.summary(mem), regionalCpu=Game.cpu.getUsed()-start;
    const roomStart=Game.cpu.getUsed(), reports=names.map(n=>({name:n,...model.roomPolicy(n,mem)}));
    const roomsCpu=Game.cpu.getUsed()-roomStart;
    const after=JSON.stringify(Memory);
    if(before!==after)throw Error('Shadow query changed persistent Memory');
    policy={region,regionalCpu,roomsCpu,memoryByteDelta:after.length-before.length,reports};
  }
  const rooms=names.map(n=>{
    const r=Game.rooms[n],c=mem.colonies[n];
    return {name:n,bank:r.storage?.store.energy,floor:c.budget?.reserveFloor,rcl:r.controller.level,progress:r.controller.progress,
      built:r.find(FIND_MY_STRUCTURES).length,flows:c.tradeFlows,bridge:c.incomeBridge,relief:c.relief?.worker,
      reason:c.expansion?.capacityReason,growth:c.growth,terminal:r.terminal?.store.energy};
  });
  console.log('OBS '+JSON.stringify({t:Game.time,generation,bytes:compare ? JSON.stringify(mem).length : undefined,bucket:Game.cpu.bucket,alerts:mem.alerts,rooms,policy,
    version:compare ? require('version') : undefined, meter:compare ? Memory.fixtureMeter : undefined,
    observationBytes:compare && mem.observation && Game.time%1500===0 ? JSON.stringify(mem.observation).length : undefined,
    observation:compare && Game.time%1500===0 && global.economyReport ? economyReport() : undefined,
    mineBirths, delivered:op?.delivered,spent:op?.spawnEnergy,
    gross:op?.deliverySample?.rate,mine:op?.reason,incident:mem.defense?.rooms[mine]?.reason,claimed:Game.rooms[mine]?.controller?.my,
    decision:mem.claimDecision?.reason,firstSpawn:Game.rooms[mine]?.find(FIND_MY_SPAWNS).length,site:mission?.child?.progress}));
};
