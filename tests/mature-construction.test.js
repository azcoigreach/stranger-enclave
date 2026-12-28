'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {world}=require('./world-rcl5');
const plain=x=>JSON.parse(JSON.stringify(x));
const {finish}=require('./mature-fixture');
test('new extensions use reserved interior positions and reject a position outside the protected boundary',()=>{
 for(const unsafe of [false,true]){
  const w=world(),record=finish(w);w.controller.level=6;
  w.h.constants.CONTROLLER_STRUCTURES.extension[6]=40;w.h.constants.CONTROLLER_STRUCTURES.tower[6]=2;w.h.constants.CONTROLLER_STRUCTURES.storage[6]=1;
  const existing=w.colony().structures,first=record.mature.buildings.find(b=>b.type==='extension'&&!existing.some(s=>s.structureType===b.type&&s.pos.x===b.x&&s.pos.y===b.y));
  if(unsafe)record.perimeter.inside=record.perimeter.inside.filter(i=>i!==first.y*50+first.x);
  w.h.load('planning.bootstrap').run(w.colony(),record,()=>true);
  if(unsafe){assert.equal(w.room.siteCalls.length,0);assert.equal(record.planning,'NO_SAFE_RESERVED_POSITION');}
  else {assert.deepEqual(w.room.siteCalls[0],plain(first));assert.ok(record.perimeter.inside.includes(first.y*50+first.x));}
 }
});

test('the mature footprint keeps every new building inside the defensive setback and away from exits',()=>{
 const w=world(),record=finish(w),perimeter=record.perimeter;
 for(const building of record.mature.buildings){
  assert.ok(building.x>=5 && building.y>=5 && building.x<=44 && building.y<=44,`exit clearance for ${building.type} at ${building.x},${building.y}`);
  const clearance=Math.min(...perimeter.tiles.map(p=>Math.max(Math.abs(p.x-building.x),Math.abs(p.y-building.y))));
  assert.ok(clearance>=3,`wall clearance ${clearance} for ${building.type} at ${building.x},${building.y}`);
 }
});

test('an adopted enclosure finishes a renewed clearance plan across subsequent ticks',()=>{
 const w=world(),record=finish(w);record.mature.policyKey='obsolete';
 for(let i=0;i<400 && (record.mature.policyKey==='obsolete'||record.mature.status!=='RESERVED');i++)w.h.load('planning.envelope').run(w.colony(),record,()=>true);
 assert.equal(record.mature.status,'RESERVED');assert.equal(record.mature.policyKey,'wall:3|edge:5');
 assert.equal(record.mature.buildings.length,92);
});

test('construction rechecks wall and exit setbacks even when a saved position is inside the enclosure',()=>{
 for(const mode of ['wall','edge']){
  const w=world(),record=finish(w);w.controller.level=6;
  w.h.constants.CONTROLLER_STRUCTURES.extension[6]=40;w.h.constants.CONTROLLER_STRUCTURES.tower[6]=2;w.h.constants.CONTROLLER_STRUCTURES.storage[6]=1;
  const existing=w.colony().structures,first=record.mature.buildings.find(b=>b.type==='extension'&&!existing.some(s=>s.structureType===b.type&&s.pos.x===b.x&&s.pos.y===b.y));
  if(mode==='wall')record.perimeter.tiles.push({type:'constructedWall',x:first.x+1,y:first.y});
  else {first.x=4;first.y=30;record.perimeter.inside.push(first.y*50+first.x);}
  assert.ok(record.perimeter.inside.includes(first.y*50+first.x));
  w.h.load('planning.bootstrap').run(w.colony(),record,()=>true);
  assert.equal(w.room.siteCalls.length,0,mode);assert.equal(record.planning,'NO_SAFE_RESERVED_POSITION',mode);
 }
});
