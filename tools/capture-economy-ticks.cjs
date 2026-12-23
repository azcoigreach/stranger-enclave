'use strict';
// Optional preload in the disposable footprint runner. Keep a stock input for each
// seed-mine purchase and selected lifecycle ticks before any intents are resolved.
const fs = require('node:fs');
const path = require('node:path');
const v8 = require('node:v8');
const {gzipSync} = require('node:zlib');

if (process.argv[1]?.endsWith('/@screeps/engine/dist/runner.js') &&
    process.cwd() === process.env.COMPARE_WORLD && process.env.COMPARE_INPUTS) {
  const packages = path.resolve(path.dirname(process.argv[1]), '../..');
  const runtime = require(path.join(packages, 'driver/lib/runtime/data'));
  const get = runtime.get;
  const milestones = new Set([1,2,25,599,600,601,900,901,925,1499,1500,1501,2441,3000,3800,3848,4000,4500]);
  let previous, previousCost = 0;

  function save(data) {
    const dest = path.join(process.env.COMPARE_INPUTS, data.time + '.v8.gz');
    if (!fs.existsSync(dest)) {
      const input = {...data, userCode:{main:data.userCode.main}};
      fs.writeFileSync(dest, gzipSync(v8.serialize(input)));
    }
  }
  runtime.get = async function(user) {
    const data = await get.call(this, user);
    if (user === 'a1123272b261687') {
      const memory = JSON.parse(data.userMemory.data || '{}');
      const cost = memory.enclave?.colonies.W7N6?.expansion?.remotes?.[0]?.spawnEnergy || 0;
      if (previous?.time === data.time-1 && cost !== previousCost) save(previous);
      if (milestones.has(data.time)) save(data);
      previous = data;
      previousCost = cost;
    }
    return data;
  };
}
