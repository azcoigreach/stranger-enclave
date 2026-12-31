'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,position}=require('./harness');

test('reuse source terrain but refresh structures, capacity and danger on every sighting',()=>{
  const h=harness(),{room,objects}=h.addRoom();
  h.load('core.memory').initialize();
  const source=objects[h.constants.FIND_SOURCES][0];
  let reads=0;
  room.getTerrain=()=>({get(x,y){reads++;return x===19&&y===19?1:0;}});
  const observe=()=>{
    h.Game.time++;
    h.load('territory.intel').observe(room,h.Memory.enclave);
    return h.Memory.enclave.intel[room.name];
  };
  assert.equal(observe().sources[0].slots.length,7);
  assert.equal(reads,16);
  objects[h.constants.FIND_STRUCTURES].push({structureType:'constructedWall',pos:position(19,20,room.name)});
  objects[h.constants.FIND_HOSTILE_CREEPS]=[{id:'raider',body:[{type:'attack',hits:100}],pos:position(21,20,room.name),owner:{username:'other'}}];
  source.energyCapacity=1500;
  const intel=observe();
  assert.equal(intel.sources[0].slots.length,6);
  assert.equal(intel.sources[0].capacity,1500);
  assert.ok(intel.unsafeUntil>h.Game.time);
  assert.equal(reads,16);
  objects[h.constants.FIND_STRUCTURES].pop();
  assert.equal(observe().sources[0].slots.length,7);
  h.Game.time+=5;
  room.getTerrain=()=>({get(){reads++;return 0;}});
  assert.equal(observe().sources[0].slots.length,8);
  assert.equal(reads,32);
  h.reset();
  assert.equal(observe().sources[0].slots.length,8);
  assert.equal(reads,48);
});

test('survey age survives serialization and a reset rebuilds geometry without stale ownership',()=>{
  const h=harness(),a=h.addRoom(),b=h.addRoom('W6N1');
  h.load('core.memory').initialize();
  let minerals=0;
  for(const {room} of [a,b]){
    const find=room.find;
    room.find=k=>{if(k===h.constants.FIND_MINERALS)minerals++;return find(k);};
  }
  const see=({room})=>{
    h.load('territory.intel').observe(room,h.Memory.enclave);
    return h.Memory.enclave.intel[room.name];
  };
  const first=see(a),other=see(b);
  assert.equal(first.vision,'owned');
  assert.notEqual(first.surveyDue,other.surveyDue);
  h.Game.time++;h.persistMemory();
  assert.equal(see(a).surveyAt,first.surveyAt);
  assert.equal(minerals,2);
  // Isolate geography reads from the separate claim-site survey.
  h.Game.cpu.bucket=0;
  h.Game.time++;a.controller.my=false;a.controller.owner={username:'new'};
  h.addWorker(a.room,'recon').memory.role='scout';
  const changed=see(a);
  assert.equal(changed.owner,'new');
  assert.equal(changed.vision,'scout');
  assert.equal(changed.surveyAt,h.Game.time);
  assert.equal(minerals,3);
  h.reset();h.Game.time++;assert.equal(see(a).surveyAt,changed.surveyAt);
  assert.equal(minerals,3);
});

test('age refresh has one bounded resource scan and a changed exit invalidates early',()=>{
  const h=harness(),a=h.addRoom(),m=h.load('core.memory').initialize();
  let scans=0,edges={3:'W4N1'};
  const find=a.room.find;
  h.Game.map.describeExits=()=>edges;
  a.room.find=k=>{if(k===h.constants.FIND_MINERALS)scans++;return find(k);};
  const see=()=>{h.load('territory.intel').observe(a.room,m);return m.intel[a.room.name];};
  const end=see().surveyDue;
  assert.ok(end>h.Game.time);
  while(++h.Game.time<end)see();
  assert.equal(scans,1);
  assert.equal(see().surveyAt,end);
  assert.equal(scans,2);
  h.Game.time++;edges={7:'W6N1'};
  assert.equal(see().surveyAt,h.Game.time);
  assert.equal(scans,3);
  assert.ok(JSON.stringify(m.intel).length<2000);
});
