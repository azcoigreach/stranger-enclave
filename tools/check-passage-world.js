'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const rows=fs.readFileSync(process.argv[2],'utf8').trim().split('\n').map(line=>JSON.parse(line));
assert.equal(rows[0].count,48);
const opened=rows.find(r=>r.count===47);
assert(opened&&opened.chosen===undefined);
assert(rows.every(r=>r.otherIntact&&[47,48].includes(r.count)));
const crosses=(row,role,loaded)=>row.crew.some(([,r,pos,energy])=>r===role&&pos.roomName==='W6N6'&&pos.x===5&&pos.y===25&&(!loaded||energy>0));
const outbound=rows.find(r=>r.t>=opened.t&&crosses(r,'remoteHauler',false));
const inbound=rows.find(r=>outbound&&r.t>outbound.t&&crosses(r,'remoteHauler',true));
const receipt=rows.find(r=>inbound&&r.t>inbound.t&&r.deposit>0);
const reuse=rows.find(r=>receipt&&r.t>receipt.t&&crosses(r,'claimer',false));
assert(outbound&&inbound&&receipt&&reuse);
assert(rows.every(r=>!Object.keys(r.alerts).length));
assert(rows.filter(r=>r.last).every(r=>r.last.started===opened.last.started&&r.last.opened===1));
console.log({opened:opened.t,worker:opened.last.worker,cost:opened.last.spent,outbound:outbound.t,
  loadedReturn:inbound.t,depositTick:receipt.t,firstDeposit:receipt.deposit,claimer:reuse.t,through:rows.at(-1).t});
