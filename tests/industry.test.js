'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {harness,position} = require('./harness');

test('RCL6 planner commissions industry from the validated footprint after essentials', () => {
  const h=harness(), {room,objects}=h.addRoom('W5N1',{level:6});
  const C=h.constants;
  C.CONTROLLER_STRUCTURES.link[6]=0;
  Object.assign(C.CONSTRUCTION_COST,{extractor:5000,terminal:100000,lab:50000});
  C.CONTROLLER_STRUCTURES.extractor[6]=1;
  C.CONTROLLER_STRUCTURES.terminal[6]=1;
  C.CONTROLLER_STRUCTURES.lab[6]=3;
  const positions=[['lab',22,18],['lab',20,18],['lab',21,19],['terminal',17,19],['extractor',14,20]];
  const buildings=positions.map(([type,x,y])=>({type,x,y}));
  room.storage={store:{energy:300000}};
  const record={budget:{reserveFloor:80000},perimeter:{version:2,tiles:[],inside:buildings.map(b=>b.y*50+b.x)},
    mature:{version:2,status:'RESERVED',policyKey:h.load('planning.mature').policyKey(),buildings,
      labInputs:[{x:20,y:18},{x:21,y:19}]}};
  const run=()=>h.load('planning.bootstrap').run(h.load('colony.snapshot').create(room),record,()=>true);
  for(const type of ['extractor','terminal','lab','lab','lab']){
    run();
    const site=room.siteCalls.at(-1);
    assert.equal(site?.type,type);
    objects[C.FIND_STRUCTURES].push({my:true,structureType:type,pos:position(site.x,site.y)});
    h.reset();
  }
  assert.deepEqual(room.siteCalls.slice(2).map(s=>s.x),[20,21,22]);
});

test('a builder occupying a lab site yields to an open neighboring tile',()=>{
  const h=harness(),{room,objects}=h.addRoom(),c=h.addWorker(room,'builder');
  c.memory.role='bootstrap';c.memory.task='BUILD';
  objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[{structureType:'lab',pos:c.pos}];
  let moved=0;c.move=()=>{moved++;return 0;};
  h.load('movement.yield').clearSites(h.load('colony.snapshot').create(room));
  assert.equal(moved,1);
  assert.equal(h.load('movement.yield').held(c),true);
});

function typedStore(values,capacity) {
  const store={...values};
  Object.defineProperty(store,'getFreeCapacity',{value:()=>capacity-Object.values(store).reduce((s,n)=>s+n,0)});
  return store;
}

test('terminal respects capacity, fee, market intent, connection and a single matched receipt across reset',()=>{
  const h=harness(), a=h.addRoom('W5N1',{level:6}), b=h.addRoom('W6N1',{level:6});
  const calls=[], receipts=[];
  h.Game.market={incomingTransactions:receipts,calcTransactionCost:()=>7};
  for(const {room} of [a,b]){
    room.storage={id:'bank'+room.name,store:typedStore({energy:200000},1000000),isActive:()=>true};
    room.terminal={id:'terminal'+room.name,room,cooldown:0,store:typedStore({},100),isActive:()=>true,
      send:(...args)=>{calls.push(args);return 0;}};
  }
  a.room.terminal.store.H=50;
  b.room.terminal.store.energy=100;
  const state=()=>({stock:{},transit:{},demand:{},mining:'',reaction:''});
  let memory={colonies:{W5N1:{budget:{reserveFloor:100000},industry:{...state(),stock:{H:50},demand:{H:20}}},
    W6N1:{budget:{reserveFloor:100000},industry:{...state(),demand:{H:30}}}}};
  const sender=()=>memory.colonies.W5N1.industry;
  const run=()=>h.load('industry.terminal').run([a,b].map(({room})=>({room,controller:room.controller,hostiles:[]})),memory);
  run();
  assert.equal(sender().terminal,'DESTINATION_FULL');
  b.room.terminal.store.energy=0;
  run();
  assert.equal(sender().terminal,'WAIT_FEE_ENERGY');
  assert.equal(sender().haul.amount,7);
  delete sender().haul;
  a.room.terminal.store.energy=7;
  a.room.terminal.cooldown=3;
  run();assert.equal(calls.length,0);
  a.room.terminal.cooldown=0;
  h.load('industry.terminal').action(a.room.terminal,()=>0);
  run();assert.equal(calls.length,0);
  h.Game.time++;
  h.Game.map.hasTerminalConnection=()=>false;
  run();assert.equal(sender().terminal,'DISCONNECTED_W6N1');assert.equal(sender().shipment,undefined);
  memory=JSON.parse(JSON.stringify(memory));h.reset();
  h.Game.map.hasTerminalConnection=()=>true;
  run();assert.equal(calls.length,1);
  const [resourceType,amount,to,description]=calls[0];
  assert.deepEqual([resourceType,amount,to],['H',30,'W6N1']);
  memory=JSON.parse(JSON.stringify(memory));h.reset();h.Game.time++;
  run();assert.equal(calls.length,1);assert.equal(sender().receipts,undefined);
  receipts.push({resourceType,amount,to,description});
  memory.colonies.W6N1.industry.stock.H=30;
  run();run();
  assert.equal(sender().shipment,undefined);assert.equal(sender().receipts.H,30);
});

test('reserved boost labs keep their minerals, cooldown and shared inputs bound reaction output',()=>{
  const h=harness();
  Object.assign(h.constants,{REACTIONS:{H:{O:'OH'},O:{H:'OH'}},LAB_REACTION_AMOUNT:5});
  h.reset();
  const {room}=h.addRoom('W5N1',{level:8});
  const bank=room.storage={id:'storage',store:typedStore({energy:100000},1000000),isActive:()=>true};
  const calls=[];
  const lab=(id,x,y,r,n)=>({id,pos:position(x,y),mineralType:r,cooldown:0,
    store:typedStore(r?{[r]:n}:{},3000),runReaction:(a,b)=>{calls.push([id,a.id,b.id]);return 0;}});
  const labs=[lab('a',20,20,'H',5),lab('b',21,21,'O',5),lab('c',20,21),lab('d',21,20),lab('boost',20,19,'Z',200)];
  const rec={mature:{labInputs:[{x:20,y:20},{x:21,y:21}]}};
  const s={stock:{H:5,O:5},transit:{},demand:{},boostLabs:['boost'],targets:{OH:100}};
  const run=()=>h.load('industry.reactions').run({room},rec,labs,s);
  labs[2].cooldown=labs[3].cooldown=1;run();
  assert.equal(s.reaction,'WAIT_OUTPUT');assert.equal(calls.length,0);
  labs[2].cooldown=labs[3].cooldown=0;run();
  assert.deepEqual(calls,[['c','a','b']]);assert.equal(s.haul,undefined);
  s.boostLabs=['a','boost'];run();
  assert.ok(!Object.hasOwn(s.inputs,'a'));assert.ok(!s.haul||s.haul.from!=='boost');
  s.stock={H:5};labs[1].store=typedStore({},3000);run();
  assert.equal(s.batch,undefined);assert.equal(s.reaction,'WAIT_STOCK');
  assert.equal(bank.store.energy,100000);
});

test('new higher-level reservations remain gated by level, budget, footprint and engine placement result',()=>{
  const h=harness(),{room,controller}=h.addRoom('W5N1',{level:5}), col=h.load('colony.snapshot').create(room);
  const types=['factory','observer','powerSpawn'];
  Object.assign(h.constants.CONSTRUCTION_COST,{factory:100000,observer:8000,powerSpawn:100000});
  h.constants.CONTROLLER_STRUCTURES.factory[7]=1;
  const buildings=types.map((type,i)=>({type,x:20+i,y:22}));
  const rec={budget:{reserveFloor:100000},perimeter:{version:2,tiles:[],inside:buildings.map(b=>b.y*50+b.x)},
    mature:{version:2,status:'RESERVED',policyKey:h.load('planning.mature').policyKey(),buildings}};
  room.storage={store:{energy:100500}};
  const run=()=>h.load('planning.industry').build(col,rec,()=>true);
  assert.equal(run(),false);controller.level=7;
  run();assert.equal(rec.planning,'INDUSTRY_WAIT_RESERVE_factory');assert.equal(room.siteCalls.length,0);
  room.storage.store.energy=300000;
  const place=room.createConstructionSite;
  room.createConstructionSite=()=>-7;run();assert.equal(rec.planning,'INDUSTRY_SITE_FAILED_factory_-7');
  assert.equal(rec.layout,undefined);room.createConstructionSite=place;
  run();assert.equal(room.siteCalls[0].type,'factory');
  col.sites.push({structureType:'factory',pos:position(20,22),progress:0,progressTotal:100000});
  controller.level=8;run();assert.equal(room.siteCalls[1].type,'observer');
  col.structures.push({structureType:'observer',pos:position(21,22)});
  run();assert.equal(room.siteCalls[2].type,'powerSpawn');
});

test('mineral staffing is affordable, requires an active extractor, and credits only resolved deliveries',()=>{
  const h=harness(),{room,objects}=h.addRoom('W5N1',{level:6});
  const c=h.load('colony.snapshot').create(room),record={budget:{reserveFloor:100000}};
  const bank=room.storage={room,id:'store',store:typedStore({energy:105000},1000000),isActive:()=>true};
  const pos=position(14,20);
  pos.isEqualTo=p=>pos.x===p.x && pos.y===p.y;
  const mineral={mineralAmount:5000,mineralType:'O',pos};
  objects[h.constants.FIND_MINERALS]=[mineral];
  const sys=h.load('industry.local');
  const run=()=>sys.run(c,record,{block:{}},new Set());
  run();
  assert.equal(record.industry.mining,'WAIT_EXTRACTOR');assert.equal(sys.request(c,record),null);
  c.structures.push({structureType:'extractor',my:true,pos,isActive:()=>true,cooldown:0});
  room.energyAvailable=349;run();assert.equal(sys.request(c,record),null);
  room.energyAvailable=350;
  assert.deepEqual([...sys.request(c,record).body],['work','work','carry','move','move']);
  const miner=h.addWorker(room,'miner');miner.memory.role='mineralMiner';miner.spawning=true;
  miner.store=typedStore({O:10},50);bank.store.O=2990;
  run();assert.equal(record.industry.mining,'TARGET_MET');
  assert.equal(record.industry.stock.O,2990);assert.equal(record.industry.transit.O,10);
  assert.equal(record.industry.delivered,undefined);
  room.getEventLog=()=>[{event:12,objectId:miner.id,data:{targetId:'store',amount:10,resourceType:'O'}}];
  h.Game.time++;bank.store.O=3000;miner.store=typedStore({},50);run();run();assert.equal(record.industry.delivered.O,10);
  delete h.Game.creeps.miner;delete bank.store.O;room.getEventLog=()=>[];mineral.mineralAmount=0;
  run();assert.equal(record.industry.mining,'DEPLETED');
  mineral.mineralAmount=15000;run();assert.equal(record.industry.minerNeeded,true);
  bank.store.energy=99999;run();assert.equal(sys.request(c,record),null);
});

test('an energy shipment leaves the room floor and funds the fee as well as the payload',()=>{
  const h=harness(), rooms=['W5N1','W6N1'].map(n=>h.addRoom(n,{level:6}).room), accepted=[];
  h.Game.market={incomingTransactions:[],calcTransactionCost:n=>Math.ceil(n/10)};
  const memory={colonies:{}};
  for(const [i,room] of rooms.entries()){
    room.storage={store:typedStore({energy:100001},1000000),isActive:()=>true};
    room.terminal={id:'terminal'+room.name,room,store:typedStore({energy:i?0:99},300000),isActive:()=>true,
      send:(...args)=>{accepted.push(args);return 0;}};
    memory.colonies[room.name]={budget:{reserveFloor:100000},industry:{
      demand:i?{energy:100101}:{},stock:{energy:i?100001:100100},transit:{}}};
  }
  h.load('industry.terminal').run(rooms.map(room=>({room,controller:room.controller,hostiles:[]})),memory);
  assert.equal(accepted[0][0],'energy');
  assert.ok(accepted[0][1]>0 && accepted[0][1]+h.Game.market.calcTransactionCost(accepted[0][1])<=99);
});

test('a disconnected or rejected supplier releases the request to another eligible terminal',()=>{
  const h=harness(),names=['W5N1','W6N1','W7N1'],accepted=[],attempted=[];
  const memory={colonies:{}},rooms=names.map(name=>h.addRoom(name,{level:6}).room);
  h.Game.market={incomingTransactions:[],calcTransactionCost:()=>2};
  for(const [i,room] of rooms.entries()){
    room.storage={id:'bank'+i,store:typedStore({energy:150000},1000000),isActive:()=>true};
    room.terminal={id:'term'+i,room,store:typedStore({energy:300,H:i===2?0:50},300000),isActive:()=>true,send:()=>{
      attempted.push(room.name);if(i===0)return -7;accepted.push(room.name);return 0;
    }};
    memory.colonies[room.name]={budget:{reserveFloor:100000},industry:{stock:{H:i===2?0:50},demand:i===2?{H:20}:{},transit:{}}};
  }
  const run=()=>h.load('industry.terminal').run(rooms.map(room=>({room,controller:room.controller,hostiles:[]})),memory);
  // Missing connectivity API is the stock private engine.
  run();
  assert.deepEqual(attempted,names.slice(0,2));assert.deepEqual(accepted,[names[1]]);
  assert.equal(memory.colonies[names[0]].industry.shipment,undefined);
  delete memory.colonies[names[1]].industry.shipment;
  attempted.length=0;h.Game.time++;h.Game.map.hasTerminalConnection=(from)=>from!==names[0];
  run();assert.deepEqual(attempted,[names[1]]);
});

test('a loaded lab courier retains its reservation and a lost courier releases it',()=>{
  const h=harness(),{room}=h.addRoom('W5N1',{level:6}),col=h.load('colony.snapshot').create(room);
  const bank=room.storage={room,id:'bank',my:true,isActive:()=>true,store:typedStore({H:100},1000000)};
  const lab={id:'lab',structureType:'lab',my:true,isActive:()=>true,store:typedStore({},3000)};
  h.Game.getObjectById=id=>id==='lab'?lab:bank;
  const job={from:'bank',to:'lab',resource:'H',amount:50};
  const rec={industry:{inputs:{lab:'H'},haul:job}};
  const [first,second]=['runner','replacement'].map(name=>{
    const c=h.addWorker(room,name);c.memory.role='industryHauler';return c;
  });
  first.store={H:50,getUsedCapacity:()=>50};first.memory.industryJob=job;
  const run=()=>h.load('industry.local').haul(col,rec,{block:{}},new Set());
  run();assert.equal(first.calls[0].target,lab);assert.equal(second.calls.length,0);
  delete h.Game.creeps.runner;
  run();assert.equal(second.calls[0].action,'withdraw');assert.equal(second.calls[0].amount,50);
});

test('a blocked extractor reservation leaves the obstacle intact and permits the terminal',()=>{
  const h=harness(),{room}=h.addRoom('W5N1',{level:6}),col=h.load('colony.snapshot').create(room);
  for(const type of ['terminal','extractor']) {h.constants.CONTROLLER_STRUCTURES[type][6]=1;h.constants.CONSTRUCTION_COST[type]=10000;}
  const slots=[{type:'extractor',x:15,y:21},{type:'terminal',x:24,y:26}];
  col.structures.push({structureType:'constructedWall',pos:position(15,21)});
  room.storage={store:{energy:200000}};
  const record={budget:{reserveFloor:100000},perimeter:{version:2,inside:slots.map(b=>b.y*50+b.x),tiles:[]},
    mature:{status:'RESERVED',policyKey:h.load('planning.mature').policyKey(),buildings:slots}};
  h.load('planning.industry').build(col,record,()=>true);
  assert.deepEqual(room.siteCalls,[{x:24,y:26,type:'terminal'}]);
  assert.equal(col.structures.at(-1).structureType,'constructedWall');
  col.structures.push({structureType:'terminal',pos:position(24,26)});
  h.load('planning.industry').build(col,record,()=>true);
  assert.equal(record.planning,'INDUSTRY_BLOCKED_extractor_15_21');assert.equal(room.siteCalls.length,1);
});
