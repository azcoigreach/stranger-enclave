'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const samples = fs.readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse);
const last = samples.at(-1);
assert.ok(samples.every(s=>Object.keys(s.alerts).length===0),'bot alerts');
assert.ok(last.generation>=2,'global reset');
if(last.variant==='fees'){
  const sent=samples.find(s=>s.shipment)?.shipment;
  assert.equal(sent?.resource,'H');
  assert.equal(sent.amount,30,'one energy pays the fee on at most 30 H between adjacent rooms');
  assert.ok(samples.every(s=>s.feeFunding.storage===s.feeFunding.floor));
  assert.equal(last.feeFunding.terminal,0);
  assert.equal(last.feeFunding.haul,undefined);
  assert.equal(last.receipts.H,30);
  assert.ok(samples.some(s=>s.supplier==='WAIT_FEE_ENERGY' && s.generation>=2));
  console.log(JSON.stringify({variant:last.variant,tick:last.t,received:last.receipts.H,floor:last.feeFunding.floor}));
  process.exit(0);
}
if(last.variant==='batch'){
  const first=samples.findIndex(s=>s.labs.some(l=>l.UH2O>=500));
  assert.ok(first>0,'first 500 product accumulated in an output');
  const active=samples.slice(0,first).filter(s=>s.batch);
  assert.ok(active.some(s=>s.reaction==='WAIT_SAFE_ACTIVE_STORAGE' && s.batch.quantity<500),'paused parent batch');
  assert.ok(active.length && active.every(s=>s.batch.product==='UH2O'));
  assert.ok(active.some(s=>s.generation>=2 && s.batch.quantity<500));
  assert.ok(samples.slice(first).some(s=>s.batch?.product==='OH'));
  assert.ok(samples.slice(first).some(s=>s.batch?.product==='UH'));
  assert.equal(last.storage.UH2O,1000);
  console.log(JSON.stringify({variant:last.variant,tick:last.t,firstBatch:samples[first].t,stored:last.storage.UH2O}));
  process.exit(0);
}
if(last.variant==='progression') {
  for(const [level,limit] of [[5,0],[6,3],[7,6],[8,10]]){
    const phase=samples.filter(s=>s.level===level);
    assert.ok(phase.length);
    const lastPhase=phase.at(-1);
    assert.equal(lastPhase.buildings.filter(t=>t==='lab').length,limit);
    for(const s of phase){
      const seen=[...s.buildings,...s.sites.map(p=>p.type)];
      assert.ok(seen.filter(t=>t==='lab').length<=limit);
      if(level<6)assert.equal(seen.length,0);
      if(level<7)assert.ok(!seen.includes('factory'));
      if(level<8)assert.ok(!seen.includes('observer') && !seen.includes('powerSpawn'));
    }
  }
  assert.ok(['extractor','terminal','factory','observer','powerSpawn'].every(t=>last.buildings.includes(t)));
  console.log(JSON.stringify({variant:last.variant,tick:last.t,buildings:last.buildings}));
  process.exit(0);
}
if (last.variant==='funding') {
  assert.ok(samples.some(s=>s.storage.energy<100000 && s.project?.requiredStorage===105000));
  assert.ok(samples.some(s=>s.sites.some(site=>site.type==='extractor')));
  assert.ok(last.buildings.includes('extractor') && last.delivered.O>0);
  console.log(JSON.stringify({variant:last.variant,tick:last.t,delivered:last.delivered,
    firstSite:samples.find(s=>s.sites.some(site=>site.type==='extractor')).t}));
  process.exit(0);
}
assert.deepEqual(last.buildings.slice().sort(),['extractor','lab','lab','lab','terminal']);
assert.equal(last.sites.length,0);
assert.ok(last.storage.UH2O>=20,'finished compound deposited in storage');
assert.ok(last.delivered.O>=20,'resolved oxygen delivery');
assert.equal(last.receipts.H,40);
assert.equal(last.receipts.U,20);
if(last.variant==='operations') {
  const downgraded=samples.filter(s=>s.level===5);
  assert.ok(downgraded.some(s=>s.carriedO>0 && s.mining==='WAIT_RCL6'),'loaded miner at RCL5');
  assert.ok(downgraded.some(s=>s.storage.O>0 && s.delivered?.O>0),'resolved RCL5 delivery');
  assert.ok(samples.some(s=>s.mining==='DEPLETED'));
  assert.ok(samples.some(s=>s.mineral>25 && s.mining==='MINING'));
  assert.equal(last.mining,'TARGET_MET');
  assert.equal(last.storage.Z,10,'contaminant drained');
} else {
  const sites=new Set(samples.flatMap(s=>s.sites.map(site=>site.id)));
  assert.equal(sites.size,5,'five unique construction sites across reset');
}
console.log(JSON.stringify({variant:last.variant,tick:last.t,generation:last.generation,
  firstCompleted:samples.find(s=>s.buildings.length===5)?.t,product:last.storage.UH2O,
  delivered:last.delivered,receipts:last.receipts}));
