'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const rows=fs.readFileSync(process.argv[2],'utf8').trim().split('\n').map(line=>JSON.parse(line));
const ledger=rows[rows.length-1].s;
const receipts={};
assert(rows.some(r=>r.generation>1&&r.carriers.some(([,pos,cargo])=>
  pos.roomName==='W6N6'&&Object.values(cargo).some(quantity=>quantity>0))));
for(const row of rows){
  for(const {data} of row.events)receipts[data.resourceType]=(receipts[data.resourceType]||0)+data.amount;
  if(row.s)assert.deepEqual(row.s.delivered,receipts,'storage transfer events at tick '+row.t);
}
assert.equal(ledger.phase,'complete');
assert.equal(Object.keys(ledger.actors).length,2);
assert.equal(ledger.cost,800);
assert.equal(ledger.losses,0);
assert(Object.keys(receipts).length>=2);
assert.deepEqual(ledger.picked,receipts);
console.log('Confirmed storage receipts',receipts);
