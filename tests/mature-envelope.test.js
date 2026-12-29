'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {world}=require('./world-rcl5');
const plain=x=>JSON.parse(JSON.stringify(x));
const {finish}=require('./mature-fixture');
test('room-wide enclosure reserves the full RCL8 footprint and a valid ten-lab reaction group',()=>{
 const w=world(),record=finish(w),plan=record.perimeter,mature=record.mature;
 assert.equal(mature?.status,'RESERVED',JSON.stringify({mature,proposal:record.perimeterProposal?.status}));
 assert.equal(plan.version,2);assert.ok(plan.inside.length>600,`expected broad usable interior, got ${plan.inside.length}`);
 const counts=Object.fromEntries([...new Set(mature.buildings.map(b=>b.type))].map(t=>[t,mature.buildings.filter(b=>b.type===t).length]));
 assert.equal(counts.extension,60);assert.equal(counts.lab,10);assert.equal(counts.spawn,3);assert.equal(counts.tower,6);assert.equal(counts.link,6);
 for(const type of ['storage','terminal','observer','powerSpawn','nuker','factory'])assert.equal(counts[type],1);
 for(const b of mature.buildings)assert.ok(plan.inside.includes(b.y*50+b.x));
 const inputs=mature.labInputs;assert.equal(inputs.length,2);
 for(const lab of mature.buildings.filter(b=>b.type==='lab'))for(const input of inputs)assert.ok(Math.max(Math.abs(lab.x-input.x),Math.abs(lab.y-input.y))<=2);
 assert.ok(w.h.load('planning.mature').access(w.colony(),mature.buildings));
 assert.equal(counts.extractor,1);
 assert.ok(plan.gates>3 && plan.gates<plan.cutSize/2);
});
test('existing inner walls produce a migration proposal without automatic demolition or outside construction',()=>{
 const w=world();w.record.perimeter={version:1,tiles:[],inside:[],status:'ENCLOSED'};
 for(let i=0;i<600 && w.record.perimeterProposal?.status!=='MIGRATION_REVIEW';i++)w.h.load('planning.envelope').run(w.colony(),w.record,()=>true);
 assert.equal(w.record.perimeter.version,1);assert.equal(w.record.perimeterProposal.status,'MIGRATION_REVIEW');
 assert.equal(w.room.siteCalls.length,0);
});
test('mature layout drafts resume after serialization and interrupted searches without changing reservations',()=>{
 const a=world(),b=world(),first=finish(a),second=finish(b,true);
 assert.equal(first.mature.status,'RESERVED');assert.deepEqual(plain(first.mature),plain(second.mature));assert.deepEqual(plain(first.perimeter),plain(second.perimeter));
});

test('mature reservations are independent of room-object insertion order',()=>{
 const a=world(),b=world();
 b.objects[b.h.constants.FIND_STRUCTURES].reverse();b.objects[b.h.constants.FIND_SOURCES].reverse();
 const x=finish(a),y=finish(b);assert.deepEqual(plain(x.mature),plain(y.mature));assert.deepEqual(plain(x.perimeter),plain(y.perimeter));
});
test('impossible envelope and invalid access delay graph rebuilds across resets, then retry',()=>{
 for(const failure of ['ROOM_ENVELOPE_IMPOSSIBLE','ROOM_ENVELOPE_ACCESS_INVALID']){
  const w=world(),{h}=w,start=h.Game.time;
  const interval=h.load('core.config').intervals.envelopeRetry;
  let builds=0;
  const install=()=>{
   const cut=h.load('planning.cut');
   cut.create=()=>{builds++;return {failed:failure==='ROOM_ENVELOPE_IMPOSSIBLE'};};
   cut.advance=()=>failure==='ROOM_ENVELOPE_IMPOSSIBLE'?null:[];
  };
  install();
  for(let t=0;t<=interval;t++){
   h.Game.time=start+t;
   if(t===3){h.reset();install();}
   const record=h.Memory.enclave.colonies[w.room.name];
   h.load('planning.envelope').run(w.colony(),record,()=>true);
   assert.equal(record.planning,failure);
   assert.equal(record.perimeterProposal,undefined);
   h.persistMemory();
  }
  assert.equal(builds,2);
 }
});
