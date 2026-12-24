'use strict';
let generation;
module.exports.loop=function(){
  if(!generation)generation=Memory.generations=(Memory.generations||0)+1;
  require('bot').loop();
  const mem=Memory.enclave, room=Game.rooms.W7N6, rec=mem.colonies[room.name];
  const stat=Memory.fixtureMeter ||= {cpu:0,busy:0,capacity:0,ticks:0,min:1000000};
  stat.cpu+=Game.cpu.getUsed();stat.ticks++;stat.busy+=Number(!!Object.values(Game.spawns)[0].spawning);stat.capacity++;
  // Record source extraction independently of the bot's settled home deliveries.
    for(const remote of Object.values(Game.rooms).filter(r=>!r.controller?.my)){
      const sources=new Set(remote.find(FIND_SOURCES).map(s=>s.id));
      for(const event of remote.getEventLog())if(event.event===EVENT_HARVEST && sources.has(event.data.targetId))
        stat.remoteHarvest=(stat.remoteHarvest || 0)+event.data.amount;
    }
  stat.min=Math.min(stat.min,room.storage.store.energy);
  const op=rec.expansion?.remotes?.[0];
  if(op && op.spawnEnergy>(stat.spent || 0)){
    (stat.births ||= []).push({tick:Game.time,cost:op.spawnEnergy-(stat.spent || 0),reason:rec.reason});
    stat.spent=op.spawnEnergy;
  }
  if(rec.investment && !stat.firstQuote)stat.firstQuote={tick:Game.time,...rec.investment};
  // Change the expected yield after admission, before the next real spawn arbitration.
  if('SCENARIO_VARIANT'==='reprice' && !stat.repriced && op && rec.investment?.decision==='FUNDED'){
    op.grossIncome=1;
    stat.repriced={tick:Game.time,sourceId:op.sourceId,remaining:rec.investment.remaining};
  }
  if(stat.repriced && !stat.reconciled && Game.time>stat.repriced.tick){
    // The engine exposes the accepted body on the next tick, independently of bot spending.
    const crew=Object.values(Game.creeps).filter(c=>c.spawning && c.memory.sourceId===stat.repriced.sourceId);
    if(crew.length)stat.nativeCrew=crew.map(c=>c.name);
    if(rec.investment?.sourceId!==stat.repriced.sourceId)stat.reconciled={tick:Game.time,spent:stat.spent || 0};
  }
  if(op?.startupPaid && !stat.commissioned)stat.commissioned={tick:Game.time,spent:op.spawnEnergy};
  if(op?.spawnEnergy && !Memory.firstSpend)Memory.firstSpend=Game.time;
  if(op?.delivered && !Memory.firstDelivery)Memory.firstDelivery=Game.time;
  if(op?.spawnEnergy && op.delivered>=op.spawnEnergy && !Memory.payback)Memory.payback=Game.time;
  if(Game.time%25)return;
  console.log('OBS '+JSON.stringify({t:Game.time,generation,bucket:Game.cpu.bucket,bytes:JSON.stringify(mem).length,
    rooms:[{name:room.name,bank:room.storage.store.energy,rcl:room.controller.level,progress:room.controller.progress,built:room.find(FIND_MY_STRUCTURES).length}],
    meter:stat,alerts:mem.alerts,reason:rec.expansion?.capacityReason,spawn:rec.reason,mine:op?.reason,delivered:op?.delivered,spent:op?.spawnEnergy,
    investment:rec.investment,firstSpend:Memory.firstSpend,firstDelivery:Memory.firstDelivery,payback:Memory.payback,
    observation:Game.time%1500===0 ? economyReport() : undefined}));
};
