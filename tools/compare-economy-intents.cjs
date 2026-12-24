'use strict';
// Stock engine 4.3.0 offline replay. Start each build in a fresh isolate on each
// captured input. Compare native intents and Memory, including the spawn decisions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {isDeepStrictEqual} = require('node:util');
const v8 = require('node:v8');
const {gunzipSync} = require('node:zlib');

const args = process.argv.slice(2);
const compareStartups = args[0] === '--startup-authorization';
const auditFunding = args[0] === '--funding-audit';
const compareReports = args[0] === '--policy-parity' || compareStartups || auditFunding;
const isolateReports = args[0] === '--report-isolation';
if (compareReports || isolateReports) args.shift();
const [server, world, inputs, ...builds] = args;
if (builds.length < 2) throw Error('Expected server, fixture world, inputs, baseline checkout and comparison checkout(s)');
if (compareStartups || auditFunding) assert.equal(builds.length,2,'Expected the reviewed and corrected PR checkouts');
const packages = path.resolve(server, 'package/node_modules');
const root = path.join(packages, '@screeps/driver');
const driver = require(root);
const vms = require(path.join(root, 'lib/runtime/user-vm'));
const ivm = require(path.join(packages, 'isolated-vm'));

const db = JSON.parse(fs.readFileSync(path.join(world, 'db.json')));
const rows = name => db.collections.find(c => c.name === name).data;
const terrain = rows('rooms.terrain');
const worldSize = require(path.join(packages, '@screeps/common')).calcWorldSize(rows('rooms'));
driver.getWorldSize = () => worldSize;
require(path.join(root, 'lib/path-finder')).init(require(path.join(root, 'native/build/Release/native')), terrain);
const size = terrain.length * 2500, buffer = new SharedArrayBuffer(size);
const cells = new Uint8Array(buffer), roomOffsets = {};
for (const [index, room] of terrain.entries()) {
  roomOffsets[room.room] = index*2500;
  cells.set(Array.from(room.terrain, Number), index*2500);
}

const modules = builds.map(dir => Object.fromEntries(fs.readdirSync(dir)
  .filter(n => n.endsWith('.js'))
  .map(n => [n === 'main.js' ? 'bot' : n.slice(0,-3), fs.readFileSync(path.join(dir,n),'utf8')])));

async function run(input, build, cpu) {
  const userId = String(build);
  await vms.create({userId, staticTerrainData:{buffer,roomOffsets}, staticTerrainDataSize:size, codeTimestamp:1});
  const entry=isolateReports ? 'bot' : 'fixture';
  const userCode = {...modules[build], fixture:input.userCode.main,
    main:`module.exports.loop=function(){Game.cpu.getUsed=()=>${cpu};require('${entry}').loop();};`};
  if (compareReports || isolateReports && build>0) {
    // Hold the observation version constant to exercise a mature ledger in
    // both builds. The default replay separately checks the real version transition.
    userCode.version=modules[0].version;
    userCode.main = `module.exports.loop=function(){
      Game.cpu.getUsed=()=>${cpu};
      require('${entry}').loop();
      const before=JSON.stringify(Memory), region=status();
      const owned=Object.values(Game.rooms).filter(r=>r.controller?.my);
      if (${build}>0 && region.policy?.rooms!==owned.length) throw Error('Missing regional policy');
      for (const room of owned) {
        const report=roomReport(room.name);
        if (${build}>0 && report.policy?.mode!=='shadow') throw Error('Missing room policy');
        if (report.policy) console.log('POLICY_SOURCES '+room.name+' '+report.policy.desiredRemoteSources);
      }
      if (JSON.stringify(Memory)!==before) throw Error('Console reports changed Memory');
    };`;
  }
  const data = new ivm.ExternalCopy({...input,userCode});
  try {
    const loop = await vms.get(userId).start.apply(undefined, [data.copyInto()]);
    let result;
    try { result = await loop.apply(undefined, [], {timeout:5000}); }
    finally { loop.release(); }
    assert.equal(result.error,undefined);
    assert.equal(result.type,'done');
    const memory = JSON.parse(result.memory.data);
    assert.equal(memory.enclave.samples.at(-1).cpu,cpu);
    assert.deepEqual(memory.enclave.alerts,{});
    if (!compareReports && !isolateReports) delete memory.enclave.observation;
    const sources=compareReports && (compareStartups || auditFunding || build>0)
      ? result.console.log.map(entry=>entry.message).filter(line=>line.startsWith('POLICY_SOURCES ')).sort() : [];
    if (compareReports && (compareStartups || auditFunding || build>0)) assert.ok(sources.length,'Missing source-equivalent reports');
    return {intents:result.intentsList, memory, sources, bytes:Buffer.byteLength(result.memory.data), cpuUsed:result.usedTime};
  } finally {
    data.release();
    vms.clear(userId);
  }
}

async function compare() {
  const files = fs.readdirSync(inputs).filter(n => n.endsWith('.v8.gz')).sort((a,b) => parseInt(a)-parseInt(b));
  const ticks = new Set(files.map(n => parseInt(n)));
  const samples = fs.readFileSync(path.join(world,'samples.jsonl'),'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(samples.at(-1).t,4500,'The comparison needs the complete footprint run');
  const purchases = samples.flatMap(s => s.mineBirths || []);
  assert.ok(purchases.length > 0,'Missing fixture purchase trace');
  for (const t of [1,601,925,1500,1501,4500,...purchases.map(p => p.tick)])
    assert.ok(ticks.has(t),'Missing footprint input at tick '+t);
  // The reviewed build's low-CPU remote intents provide independent, exact
  // expected bodies, names and targets for the corrected high-CPU arbitration.
  const lowCpuCrews=new Map();
  for (const cpu of [10,220]) {
    let spawnIntents = 0, sourceComparisons = 0, restoredIntents=0;
    const mineSpawns = [], byteDeltas=[];
    let baseCPU=0, candidateCPU=0;
    for (const file of files) {
      const input = v8.deserialize(gunzipSync(fs.readFileSync(path.join(inputs,file))));
      const expected = await run(input,0,cpu);
      let expectedIntents=expected.intents;
      if(compareStartups && cpu===10){
        lowCpuCrews.set(file,Object.entries(expectedIntents).filter(([,obj])=>
          /^(reserver|remoteMiner|remoteHauler)-/.test(obj.createCreep?.name || '')));
      }else if(compareStartups){
        expectedIntents={...expectedIntents};
        for(const [id,obj] of lowCpuCrews.get(file)){
          if(expectedIntents[id]?.createCreep)continue;
          expectedIntents[id]={...expectedIntents[id],createCreep:obj.createCreep};
          restoredIntents++;
        }
      }
      let originalSources=compareStartups || auditFunding ? expected.sources : undefined;
      for (let i=1;i<builds.length;i++) {
        const actual = await run(input,i,cpu);
        const where = `tick ${input.time}, CPU ${cpu}, ${builds[i]}`;
        if (compareReports && originalSources) {
          assert.deepEqual(actual.sources,originalSources,'Desired source equivalents changed at '+where);
          sourceComparisons+=actual.sources.length;
        }
        originalSources=actual.sources;
        if(auditFunding){
          byteDeltas.push(actual.bytes-expected.bytes);
          baseCPU+=expected.cpuUsed;candidateCPU+=actual.cpuUsed;
          for(const id of new Set([...Object.keys(expectedIntents),...Object.keys(actual.intents)])){
            const before=expectedIntents[id] || {}, after=actual.intents[id] || {};
            for(const action of new Set([...Object.keys(before),...Object.keys(after)])){
              if(!isDeepStrictEqual(before[action],after[action]))
                console.log(JSON.stringify({tick:input.time,cpu,id,action,before:before[action],after:after[action]}));
            }
          }
        }else assert.deepEqual(actual.intents, expectedIntents, 'Intent difference at '+where);
        if(!compareStartups && !auditFunding)assert.deepEqual(actual.memory, expected.memory, 'Operational Memory difference at '+where);
      }
      for (const entity of Object.values(expected.intents)) {
        if (!entity.createCreep) continue;
        spawnIntents++;
        const name = entity.createCreep.name;
        if (/^(reserver|remoteMiner|remoteHauler)-W7N6-/.test(name)) mineSpawns.push(name);
      }
    }
    if(compareStartups && cpu===220)assert.ok(restoredIntents>0,'Missing recovered remote spawn intents');
    if(auditFunding){
      byteDeltas.sort((a,b)=>a-b);
      console.log(JSON.stringify({cpu, memoryDeltaBytes:{min:byteDeltas[0],
        median:byteDeltas[Math.floor(byteDeltas.length/2)],max:byteDeltas.at(-1)},
        meanNativeCPU:{base:baseCPU/files.length,candidate:candidateCPU/files.length}}));
    }
    console.log(JSON.stringify({...(compareStartups ? {restoredIntents} : {}),cpu, inputs:files.length, builds:builds.length, sourceComparisons, spawnIntents, mineSpawns}));
  }
}
compare().catch(e => { console.error(e); process.exitCode=1; });
