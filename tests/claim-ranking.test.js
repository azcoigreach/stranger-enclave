'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./harness');
test('claim inventory scores sources, safe neighborhoods, shelter and a usable mineral gap',()=>{
 const h=harness(),home=h.addRoom('W3N3',{level:7}),m=h.load('core.memory').initialize();
 const names=['W2N3','W3N2','W4N3'];
 h.Game.time=20;home.room.storage={my:true,store:{getUsedCapacity:()=>0}};
 home.objects[h.constants.FIND_STRUCTURES].push({structureType:'lab',my:true,isActive:()=>true});
 m.intel[home.room.name]={lastSeen:20,kind:'owned',owner:'test',exits:names,mineral:'H'};
 for(const [i,n] of names.entries())m.intel[n]={kind:'controller',lastSeen:20,mineral:i===2?'O':'H',exits:[home.room.name],
   claimSurvey:{tick:20,site:{x:22,y:22,space:20,travel:20,perimeter:i===1?8:20}},sources:Array(i===0?2:1).fill({slots:[{},{}]})};
 const rank=()=>{h.load('expansion.ranking').update(h.Memory.enclave);return h.Memory.enclave.claimRanking.rooms;};
 let rows=rank();assert.equal(rows[0].name,names[0]);assert.ok(rows.find(r=>r.name===names[1]).defense>rows[0].defense);
 m.mineralNeeds=['O'];rows=rank();assert.equal(rows[0].name,names[2]);assert.equal(rows[0].mineral,24);
 const before=JSON.stringify(rows);h.reset();assert.equal(JSON.stringify(rank()),before);
 const mem=h.Memory.enclave;mem.intel[names[0]].unsafeUntil=500;mem.intel[names[1]].lastSeen=-1000;
 rows=rank();assert.equal(rows.find(r=>r.name===names[0]).status,'contested');assert.ok(mem.claimRanking.resurvey.includes(names[1]));
 assert.equal(rows.length,81);
});
