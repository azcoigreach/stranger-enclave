'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const rows=fs.readFileSync(process.argv[2],'utf8').trim().split('\n').map(line=>JSON.parse(line));
if(process.argv[3]==='scout-wall'){
  const scoutIn=(r,room)=>(r.scoutRooms||[r.scout?.roomName]).includes(room);
  const survey=rows.find(r=>scoutIn(r,'W8N6') && r.surveyed===r.t);
  const opened=rows.find(r=>r.wallCount===47 && r.wall===undefined && r.opened===1);
  assert.ok(survey && opened && survey.t<opened.t,'scout surveys another room before the opening');
  assert.ok(rows.some(r=>r.goals?.includes('exit/W6N6/W5N6')),'blocked exit recorded');
  assert.ok(rows.every(r=>r.otherWallsIntact!==false && !Object.keys(r.alerts).length));
  assert.ok(opened.totalSpent>750,'the opening required replacement workers');
  const reuse=rows.find(r=>r.t>=opened.t && scoutIn(r,'W5N6') && r.beyond===r.t);
  assert.ok(reuse,'scout reaches the survey beyond the completed opening');
  console.log({survey:survey.t,opened:opened.t,spent:opened.totalSpent,reuse:reuse.t});
  process.exit(0);
}
if(process.argv[3]==='open-entrance'){
  const at=(row,name)=>row.crew.find(c=>c[0]===name)?.[2];
  const minerAt=(row)=>at(row,'route-miner');
  const escaped=rows.find(r=>minerAt(r)?.roomName==='W7N6');
  const mining=rows.find(r=>escaped&&r.t>escaped.t&&minerAt(r)?.roomName==='W6N6'&&
    Math.max(Math.abs(minerAt(r).x-12),Math.abs(minerAt(r).y-25))===1);
  const receipt=rows.find(r=>mining&&r.t>mining.t&&r.deposit>0);
  assert.ok(escaped&&mining&&receipt,'stranded miner escapes, reaches source and hauler delivers');
  assert.ok(rows.some(r=>r.reserved>0),'controller reservation succeeds');
  assert.ok(rows.every(r=>r.count===30&&r.otherIntact&&r.chosen===250000&&!Object.keys(r.alerts).length));
  console.log({escaped:escaped.t,mining:mining.t,firstDeposit:receipt.deposit,depositTick:receipt.t});
  process.exit(0);
}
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
