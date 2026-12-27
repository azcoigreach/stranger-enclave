'use strict';

module.exports.loop = function () {
  const memory = require('core.memory').initialize();
  if (!memory.pixels) memory.pixels = {enabled: 'once'};
  require('bot').loop();
  const room = Game.rooms[memory.home];
  console.log('OBS ' + JSON.stringify({
    t: Game.time, bucket: Game.cpu.bucket, cpu: Game.cpu.getUsed(), limit: Game.cpu.limit,
    supported: typeof Game.cpu.generatePixel === 'function', pixels: memory.pixels,
    cpuSamples: memory.samples.length, alerts: memory.alerts,
    harvested: room.getEventLog().filter(e => e.event === EVENT_HARVEST).length,
    spawnDecision: memory.colonies[room.name].reason, defenseTick: memory.defense.tick,
  }));
};
