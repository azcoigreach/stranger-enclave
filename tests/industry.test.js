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
  room.energyAvailable=room.energyCapacityAvailable=349;run();assert.equal(sys.request(c,record),null);
  room.energyCapacityAvailable=1400;
  assert.equal(sys.request(c,record).body.length,20);
  bank.store.energy=100350;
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

function reviewLabs(targets,stock) {
  const h=harness();
  Object.assign(h.constants,{LAB_REACTION_AMOUNT:5,REACTIONS:{H:{O:'OH',U:'UH'},UH:{OH:'UH2O'}}});
  h.reset();
  const {room}=h.addRoom('W5N1',{level:6});
  room.storage={id:'bank',store:typedStore(stock,1000000),isActive:()=>true};
  const s={stock:{...stock},transit:{},demand:{},targets};
  const labs=['a','b','c'].map((id,i)=>({id,pos:position(20+i,20),store:typedStore({},3000),cooldown:0,runReaction:()=>0}));
  function run() {
    delete s.haul;s.demand={};
    h.load('industry.reactions').run({room},{},labs,s);
  }
  return {h,s,labs,room,run};
}

test('reserve shared precursors across both branches and independent targets, using an existing intermediate once',()=>{
  const {s,run}=reviewLabs({UH2O:20,OH:10},{H:100,O:100,U:100,OH:5});
  run();assert.equal(s.demand.OH,30);assert.equal(s.demand.H,45);assert.equal(s.demand.O,25);assert.equal(s.demand.U,20);
});

test('a parent batch survives serialized memory after its first resolved reaction',()=>{
  const {h,s,labs,run}=reviewLabs({UH2O:1000},{UH:500,OH:500,U:500,O:500,H:1000});
  labs[0].mineralType='UH';labs[1].mineralType='OH';
  labs[0].store=typedStore({UH:500},3000);labs[1].store=typedStore({OH:500},3000);
  run();assert.equal(s.batch.product,'UH2O');
  s.batch=JSON.parse(JSON.stringify(s.batch));h.reset();h.Game.time++;
  s.stock.UH=s.stock.OH=labs[0].store.UH=labs[1].store.OH=495;
  s.stock.UH2O=5;labs[2].mineralType='UH2O';labs[2].store=typedStore({UH2O:5},3000);
  run();assert.equal(s.batch.product,'UH2O');assert.equal(s.batch.quantity,495);assert.equal(s.haul,undefined);
});

test('output waits through small production, drains near capacity and on completion',()=>{
  const {s,labs,run}=reviewLabs({OH:3000},{H:500,O:500,OH:5});
  labs[2].mineralType='OH';labs[2].store=typedStore({OH:5},3000);
  run();assert.equal(s.haul?.from,'bank');
  labs[2].store.OH=s.stock.OH=2995;
  run();assert.equal(s.haul?.from,'c');
  labs[2].store.OH=s.stock.OH=3000;
  run();assert.equal(s.batch,undefined);assert.equal(s.haul?.from,'c');
});

test('industry cleanup removes dead memory and protects spawning and live crews',()=>{
  const h=harness({creeps:{deadMiner:{role:'mineralMiner'},deadHauler:{role:'industryHauler'},pending:{role:'industryHauler'}}});
  const {room,spawn}=h.addRoom();spawn.spawning={name:'pending'};h.addWorker(room,'live').memory.role='mineralMiner';
  h.load('core.memory').initialize();assert.deepEqual(Object.keys(h.Memory.creeps).sort(),['live','pending']);
});

test('reserved lab outputs fall back within range while a missing input keeps priority',()=>{
  const h=harness(),{room}=h.addRoom('W5N1',{level:6}),col=h.load('colony.snapshot').create(room);
  h.constants.CONTROLLER_STRUCTURES.lab[6]=3;h.constants.CONSTRUCTION_COST.lab=50000;
  const slots=[20,21,22,30,19].map(x=>({type:'lab',x,y:20}));
  const record={budget:{reserveFloor:100000},perimeter:{version:2,inside:slots.map(p=>1000+p.x),tiles:[]},
    mature:{status:'RESERVED',policyKey:h.load('planning.mature').policyKey(),buildings:slots,labInputs:slots.slice(0,2)}};
  room.storage={store:{energy:300000}};
  const structure=(x,t)=>({structureType:t,my:true,pos:position(x,20)});
  col.structures.push(structure(20,'lab'),structure(21,'constructedWall'),structure(22,'constructedWall'));
  const run=()=>h.load('planning.industry').build(col,record,()=>true);
  run();assert.equal(room.siteCalls.length,0);
  col.structures.find(s=>s.pos.x===21).structureType='lab';
  run();assert.deepEqual(room.siteCalls,[{x:19,y:20,type:'lab'}]);
});

test('fee staging and actual withdrawals respect earlier storage pickups',()=>{
  const h=harness(), rooms=['W5N1','W6N1'].map(name=>h.addRoom(name,{level:6}).room);
  h.Game.market={incomingTransactions:[],calcTransactionCost:()=>100};
  const memory={colonies:{}};
  for(const [i,room] of rooms.entries()){
    room.storage={id:'bank'+i,room,isActive:()=>true,store:typedStore({energy:100100},1000000)};
    room.terminal={id:'term'+i,room,isActive:()=>true,store:typedStore({H:i?0:50},300000)};
    memory.colonies[room.name]={budget:{reserveFloor:100000},industry:{demand:i?{H:50}:{},stock:{H:i?0:50},transit:{}}};
  }
  const cols=rooms.map(room=>({room,controller:room.controller,hostiles:[]}));
  const rec=memory.colonies.W5N1, reservations=new Map([['pickup:bank0',80]]);
  h.load('industry.terminal').run(cols,memory,reservations);
  assert.equal(rec.industry.haul,undefined,'a flat fee of 100 cannot be funded');
  h.Game.market.calcTransactionCost=n=>n;
  h.load('industry.terminal').run(cols,memory,reservations);
  assert.equal(rec.industry.haul?.amount,20);
  const c=h.addWorker(rooms[0],'courier');c.memory.role='industryHauler';
  h.Game.getObjectById=()=>rooms[0].storage;
  reservations.set('pickup:bank0',95);
  h.load('industry.local').haul(cols[0],rec,memory,new Set(),reservations);
  assert.equal(c.calls[0].amount,5);assert.equal(reservations.get('pickup:bank0'),100);
});

test('fee already staged at the floor dispatches while an energy-full recipient frees capacity',()=>{
  const h=harness(),rooms=['W5N1','W6N1'].map(n=>h.addRoom(n,{level:6}).room),memory={colonies:{}},calls=[];
  h.Game.market={incomingTransactions:[],calcTransactionCost:()=>7};
  for(const [i,room] of rooms.entries()){
    room.storage={id:'bank'+i,room,isActive:()=>true,store:typedStore({energy:i?150000:100000},1000000)};
    room.terminal={id:'term'+i,room,isActive:()=>true,store:typedStore({energy:i?300000:7,H:i?0:50},300000),
      send:(...args)=>{calls.push(args);return 0;}};
    memory.colonies[room.name]={budget:{reserveFloor:100000},industry:{stock:{energy:i?450000:100007,H:i?0:50},transit:{},demand:i?{H:50}:{}}};
  }
  const cols=rooms.map(room=>({room,controller:room.controller,hostiles:[]}));
  const [a,b]=rooms,src=memory.colonies[a.name].industry,dst=memory.colonies[b.name].industry;
  b.terminal.store.energy=0;h.load('industry.terminal').run(cols,memory);assert.equal(calls.length,1);
  delete src.shipment;h.Game.time++;a.storage.store.energy+=500;src.stock.energy+=500;
  b.terminal.store.energy=300000;dst.demand={energy:450100};
  h.load('industry.terminal').run(cols,memory);
  assert.equal(dst.haul?.resource,'energy');assert.equal(dst.haul?.to,'bank1');
});

test('an unfunded room can commission a courier and recover usable headroom from its terminal',()=>{
  const h=harness(),{room}=h.addRoom('W5N1',{level:6}),col=h.load('colony.snapshot').create(room);
  room.energyAvailable=100;room.energyCapacityAvailable=800;
  room.storage={id:'bank',room,store:typedStore({energy:100000},1000000),isActive:()=>true};
  room.terminal={id:'term',room,store:typedStore({energy:3000},300000),isActive:()=>true};
  const rec={budget:{reserveFloor:100000}},local=h.load('industry.local');
  local.run(col,rec,{},new Set());local.haul(col,rec,{},new Set());
  assert.ok(rec.industry.haul?.amount>=800);
  assert.equal(local.request(col,rec)?.body.length,16);
  room.storage.store.energy-=250;
  local.run(col,rec,{},new Set());
  // A terminal staging request also needs the currently unfunded first courier.
  rec.industry.haul={from:'bank',to:'term',resource:'H',amount:20};
  local.haul(col,rec,{},new Set());
  assert.ok(rec.industry.haul.amount>=1050);
});

test('a carrier can spend the last available fee and dispatch from the floor before recovery takes it back',()=>{
  const h=harness(), memory={colonies:{},block:{}}, sends=[];
  const rooms=['W5N1','W6N1'].map(name=>h.addRoom(name,{level:6}).room);
  for(const [i,room] of rooms.entries()){
    room.storage={id:'bank'+i,my:true,room,isActive:()=>true,store:typedStore({energy:100007},1000000)};
    room.terminal={id:'term'+i,my:true,room,isActive:()=>true,store:typedStore({H:i?0:20},300000),
      send:(...args)=>{sends.push(args);return 0;}};
    memory.colonies[room.name]={budget:{reserveFloor:100000},industry:{targets:i?{H:20}:{}}};
  }
  h.Game.market={incomingTransactions:[],calcTransactionCost:()=>7};
  const cols=rooms.map(room=>h.load('colony.snapshot').create(room));
  const [origin]=rooms, donor=memory.colonies[origin.name];
  const courier=h.addWorker(origin,'courier');courier.memory.role='industryHauler';
  h.Game.getObjectById=id=>[origin.storage,origin.terminal].find(s=>s.id===id);
  const run=()=>{
    const local=h.load('industry.local'), jobs=new Map();
    for(const c of cols)local.run(c,memory.colonies[c.room.name],memory,new Set());
    h.load('industry.terminal').run(cols,memory,jobs);
    local.haul(cols[0],donor,memory,new Set(),jobs);
  };
  run();assert.equal(courier.calls.at(-1).action,'withdraw');assert.equal(courier.calls.at(-1).amount,7);
  donor.investment={remaining:2650};
  origin.storage.store.energy=100000;courier.store.energy=7;h.Game.time++;h.reset();
  run();assert.equal(courier.calls.at(-1).target,origin.terminal);
  courier.store.energy=0;courier.calls.length=0;origin.terminal.store.energy=7;h.Game.time++;
  run();assert.equal(sends.length,1);assert.deepEqual(sends[0].slice(0,3),['H',20,rooms[1].name]);
  assert.equal(donor.industry.haul,undefined);assert.equal(courier.calls.length,0);
});

test('a loaded miner delivers after a downgrade and yields to evacuation',()=>{
  const h=harness(),{room}=h.addRoom('W5N1',{level:5}),col=h.load('colony.snapshot').create(room);
  const bank=room.storage={id:'bank',room,store:typedStore({},10000),isActive:()=>true};
  const rec={industry:{}}, miner=h.addWorker(room,'miner');
  miner.memory.role='mineralMiner';miner.store=typedStore({O:12},50);
  const run=evacuated=>h.load('industry.local').run(col,rec,{},evacuated);
  run(new Set(['miner']));assert.equal(miner.calls.length,0);
  run(new Set());assert.deepEqual(miner.calls.map(c=>[c.action,c.target.id,c.resource]),[['transfer','bank','O']]);
  assert.equal(rec.industry.minerNeeded,false);assert.equal(bank.store.O,undefined);
});

test('a hostile interruption retains the partially consumed parent batch across reset',()=>{
  const {h,s,labs,room}=reviewLabs({UH2O:1000},{energy:200000,H:1000,U:500,O:500});
  for(const [i,r] of ['UH','OH','UH2O'].entries()){
    Object.assign(labs[i],{mineralType:r,my:true,structureType:'lab',isActive:()=>true,
      store:typedStore({[r]:i===2?5:495},3000)});
  }
  const col={room,structures:labs,controller:room.controller,hostiles:[{}]};
  let rec={budget:{reserveFloor:100000},industry:{...s,batch:{product:'UH2O',reagents:['UH','OH'],finishStock:500,quantity:500}}};
  const run=()=>h.load('industry.local').run(col,rec,{},new Set());
  run();assert.equal(rec.industry.batch?.product,'UH2O');assert.equal(rec.industry.haul,undefined);
  h.reset();rec=JSON.parse(JSON.stringify(rec));h.Game.time++;col.hostiles=[];
  run();assert.equal(rec.industry.batch?.quantity,495);assert.equal(rec.industry.reaction,'REACTING');
});

test('cleanup can use normal courier funding and stale jobs cannot create empty or unfunded bodies',()=>{
  const h=harness(),{room}=h.addRoom('W5N1',{level:6}),col=h.load('colony.snapshot').create(room);
  room.energyCapacityAvailable=800;
  room.storage={id:'bank',store:typedStore({energy:101000},1000000),isActive:()=>true};
  room.terminal={id:'term',store:typedStore({energy:50},300000),isActive:()=>true};
  const rec={budget:{reserveFloor:100000},industry:{haul:{from:'term',to:'bank',resource:'energy',amount:50}}};
  const request=()=>h.load('industry.local').request(col,rec);
  assert.equal(request()?.body.length,16);
  room.storage.store.energy=99900;rec.industry.haul.amount=800;assert.equal(request(),null);
  room.terminal.store.energy=800;assert.equal(request()?.role,'industryHauler');
  h.addWorker(room,'courier').memory.role='industryHauler';rec.industry.minerNeeded=true;
  assert.equal(request(),null);
  delete h.Game.creeps.courier;rec.industry.haul.resource='H';assert.equal(request(),null);
});

test('disabled industry workers release jobs and functional miners can still unload after losing WORK',()=>{
  const h=harness(),{room,objects}=h.addRoom('W5N1',{level:6}),col=h.load('colony.snapshot').create(room);
  const bank=room.storage={id:'bank',room,store:typedStore({energy:110000,H:50},1000000),isActive:()=>true};
  room.energyCapacityAvailable=800;
  const pos=position(14,20);pos.isEqualTo=p=>p===pos;
  objects[h.constants.FIND_MINERALS]=[{mineralAmount:500,mineralType:'O',pos}];
  col.structures.push({my:true,isActive:()=>true,structureType:'extractor',pos,cooldown:0});
  const rec={budget:{reserveFloor:100000}},sys=h.load('industry.local');
  const miner=h.addWorker(room,'miner');miner.memory.role='mineralMiner';miner.body[0].hits=0;miner.store=typedStore({O:12},50);
  const stuck=h.addWorker(room,'stuck');stuck.memory.role='industryHauler';stuck.body[2].hits=0;
  stuck.store={H:10,getUsedCapacity:()=>10};
  sys.run(col,rec,{},new Set());
  assert.equal(sys.request(col,rec)?.role,'mineralMiner');
  assert.equal(miner.calls[0]?.action,'transfer');assert.equal(rec.industry.transit.O,12);
  assert.equal(rec.industry.transit.H,undefined);
  rec.industry.haul={from:'bank',to:'term',resource:'H',amount:50};
  assert.equal(sys.request(col,rec)?.role,'industryHauler');
  const runner=h.addWorker(room,'runner');runner.memory.role='industryHauler';runner.spawning=true;
  assert.equal(sys.request(col,rec)?.role,'mineralMiner');runner.spawning=false;
  h.Game.getObjectById=()=>bank;
  sys.haul(col,rec,{},new Set());assert.equal(stuck.calls.length,0);assert.equal(runner.calls[0]?.action,'withdraw');
});

test('a donor at the reserve floor sends the largest mineral shipment its terminal fee can fund',()=>{
  const h=harness(),rooms=['W5N1','W6N1'].map(n=>h.addRoom(n,{level:6}).room);
  const memory={colonies:{}},sends=[];
  h.Game.market={incomingTransactions:[],calcTransactionCost:n=>Math.ceil(n/4)};
  for(const [i,room] of rooms.entries()){
    room.storage={id:'bank'+i,room,isActive:()=>true,store:typedStore({energy:100000},1000000)};
    room.terminal={id:'term'+i,room,isActive:()=>true,store:typedStore(i?{}:{energy:3,H:50},300000),
      send:(...args)=>{sends.push(args);return 0;}};
    memory.colonies[room.name]={budget:{reserveFloor:100000},industry:{stock:{H:i?0:50},demand:i?{H:50}:{},transit:{}}};
  }
  const stranded=h.addWorker(rooms[1],'stranded');stranded.memory.role='industryHauler';stranded.body[1].hits=0;
  stranded.memory.industryJob={to:'term1',amount:300000};
  h.load('industry.terminal').run(rooms.map(room=>({room,controller:room.controller,hostiles:[]})),memory);
  assert.deepEqual(sends[0]?.slice(0,3),['H',12,rooms[1].name]);
});

test('a threatened terminal can receive reserve relief before a competing mineral order',()=>{
  const h=harness(),a=h.addRoom('W5N1',{level:6}),b=h.addRoom('W6N1',{level:6});
  const sent=[];
  h.Game.market={incomingTransactions:[],calcTransactionCost:n=>Math.ceil(n/10)};
  for(const {room} of [a,b]){
    room.storage={id:'bank'+room.name,store:typedStore({energy:100000},1000000),isActive:()=>true};
    room.terminal={id:'terminal'+room.name,room,cooldown:0,store:typedStore({},300000),isActive:()=>true,
      send:(...args)=>{sent.push(args);return 0;}};
  }
  a.room.terminal.store.energy=1100;
  a.room.terminal.store.H=500;
  b.room.storage.store.energy=98000;
  const col=[a,b].map(({room},i)=>({room,controller:room.controller,hostiles:i ? [{}] : []}));
  const memory={colonies:Object.fromEntries(col.map(({room})=>[room.name,{budget:{reserveFloor:100000},
    industry:{targets:{H:500},stock:{energy:room.storage.store.energy+(room.terminal.store.energy||0),H:room.terminal.store.H||0},
      demand:room===b.room?{H:500}:{},transit:{}}}]))};
  h.load('industry.terminal').run(col,memory);
  assert.deepEqual(sent[0]?.slice(0,3),['energy',1000,b.room.name]);
  assert.equal(memory.colonies[b.room.name].industry.shipment,undefined);
});

function marketWorld(names=['W5N1','W6N1']){
  const h=harness();Object.assign(h.constants,{ORDER_BUY:'buy',ORDER_SELL:'sell'});h.reset();
  const rooms=names.map(name=>h.addRoom(name,{level:6})), [a,b]=rooms, calls=[],book=[],orders={};
  const colonies=rooms.map(({room})=>({room,controller:room.controller,hostiles:[]}));
  const memory={colonies:{}};
  for(const {room} of colonies){
    room.storage={my:true,id:'bank'+room.name,store:typedStore({energy:10000,H:3000},1000000),isActive:()=>true};
    room.terminal={my:true,id:'term'+room.name,room,store:typedStore({energy:0,H:0},300000),isActive:()=>true,cooldown:0};
    memory.colonies[room.name]={budget:{reserveFloor:10000},growth:{extra:5000,balance:0},industry:{stock:{H:3000},demand:{},transit:{}}};
  }
  h.Game.map.describeExits=()=>({});h.Game.map.hasTerminalConnection=(_,to)=>to!=='W9N9';
  h.Game.market={credits:5000000,orders,incomingTransactions:[],outgoingTransactions:[],
    getHistory:()=>['03','02','01'].map(day=>({date:'2026-12-'+day,volume:10000,avgPrice:150})),
    calcTransactionCost:(n,from,to)=>Math.ceil(n*(to==='W8N1'?0.8:0.1)),getAllOrders:({type,resourceType})=>book.filter(o=>o.type===type&&o.resourceType===resourceType),
    createOrder:o=>{calls.push(['order',o]);return 0;},cancelOrder:id=>{calls.push(['cancel',id]);return 0;},
    deal:(...args)=>{calls.push(['deal',...args]);return 0;}};
  const run=t=>{h.Game.time=t;h.load('industry.market').run(colonies,memory,new Map());};
  return {h,a,b,colonies,memory,book,calls,orders,run};
}

test('a finite energy bid covers only remaining demand, survives reset and yields to internal supply',()=>{
  const {h,a,b,memory,calls,orders,run}=marketWorld();
  run(100);assert.equal(calls.length,1);const bid=calls[0][1];
  assert.equal(bid.totalAmount,5000);assert.equal(bid.price,115);
  orders.owned={...bid,id:'owned',created:100,remainingAmount:4200};
  orders.human={...bid,id:'human',created:1,remainingAmount:1000};
  memory.market=JSON.parse(JSON.stringify(memory.market));h.reset();run(200);
  assert.equal(calls.length,1);assert.equal(memory.market.bid.id,'owned');
  b.room.storage.store.energy=70000;run(300);
  assert.deepEqual(calls.at(-1),['cancel','owned']);assert.equal(memory.market.bid,undefined);
  a.room.storage.store.energy=10000;run(400);assert.equal(calls.length,2);
});

test('only a connected affordable delivered quote wins and only a settled purchase is counted',()=>{
  const {h,a,b,memory,book,calls,run}=marketWorld();
  b.room.storage.store.energy=15000;a.room.terminal.store.energy=500;
  for(const [id,roomName,price] of [['near','W5N2',90],['far','W8N1',45],['disconnected','W9N9',1]])
    book.push({id,roomName,price,type:'sell',resourceType:'energy',amount:3000});
  run(100);assert.deepEqual(calls,[['deal','near',3000,a.room.name]]);
  assert.equal(memory.colonies[a.room.name].tradeFlows,undefined);
  h.Game.market.incomingTransactions=[{time:100,to:a.room.name,from:'W5N2',amount:3000,resourceType:'energy',order:{id:'near',price:90,type:'sell'}}];
  run(200);h.reset();run(300);
  const totals=memory.colonies[a.room.name].tradeFlows;
  assert.equal(totals.energyIn,3000);assert.equal(totals.marketFees,300);assert.equal(totals.creditsSpent,270000);
});
test('overflow sales preserve native stock and internal orders, and a credit floor blocks new bids',()=>{
  const {h,a,b,memory,book,calls,run}=marketWorld();
  h.Game.market.credits=1000020;run(100);assert.equal(calls.length,0);
  for(const {room} of [a,b])room.storage.store.energy=20000;
  const state=memory.colonies[a.room.name].industry;
  const original=a.room.find.bind(a.room);a.room.find=k=>k===h.constants.FIND_MINERALS?[{mineralType:'H'}]:original(k);
  state.stock.H=4200;a.room.terminal.store.H=1200;a.room.terminal.store.energy=300;
  memory.colonies[b.room.name].industry.demand.H=3500;
  book.push({id:'bid',roomName:'W5N2',type:'buy',resourceType:'H',price:200,amount:2000});
  run(200);assert.deepEqual(calls,[['deal','bid',700,a.room.name]]);
  h.Game.market.getHistory=()=>-10;run(300);assert.equal(memory.market.reason,'WAIT_MARKET_HISTORY');
});

test('a disappearing ask leaves no purchased energy and can fall back to an affordable standing bid',()=>{
  const {h,a,b,memory,book,calls,run}=marketWorld();
  b.room.storage.store.energy=15000;a.room.terminal.store.energy=500;
  book.push({id:'vanished',roomName:'W5N2',price:80,type:'sell',resourceType:'energy',amount:1000});
  run(100);assert.equal(memory.market.reason,'PURCHASE_SUBMITTED');
  book.length=0;run(112);
  assert.equal(memory.market.reason,'DEAL_UNCONFIRMED');assert.equal(memory.market.lastBuy,undefined);
  h.reset();run(200);
  assert.equal(calls.at(-1)[0],'order');assert.equal(memory.colonies[a.room.name].tradeFlows,undefined);
});

test('two buyers share one donor budget including fees regardless of room enumeration order',()=>{
  for(const reverse of [false,true]){
    const {b,colonies,calls,run}=marketWorld(['W5N1','W6N1','W7N1']);
    colonies[2].room.storage.store.energy=20500; // 5,000 available for delivery plus its 500 fee.
    if(reverse)colonies.reverse();
    run(100);
    assert.equal(calls.length,1);
    assert.equal(calls[0][1].roomName,b.room.name);
    assert.equal(calls[0][1].totalAmount,5000);
  }
  // When the first room already has a bid, direct the flexible donor to the other buyer.
  const {a,colonies,calls,memory,orders,run}=marketWorld(['W5N1','W6N1','W7N1']);
  colonies[2].room.storage.store.energy=15000;
  run(100);
  const bid=calls[0][1];
  assert.equal(bid.roomName,a.room.name);
  orders.active={...bid,id:'active',created:100,remainingAmount:5000};
  colonies[2].room.storage.store.energy+=5500;
  run(200);
  assert.equal(memory.market.bid?.id,'active');
  assert.equal(calls.length,1);
});

test('a pending small energy send covers only its payload and debits its donor for payload and fee',()=>{
  const {a,b,memory,calls,orders,run}=marketWorld();
  b.room.storage.store.energy=16320;
  memory.colonies[b.room.name].industry.shipment={resource:'energy',destination:a.room.name,amount:200,fee:20,tick:100};
  run(100);
  assert.equal(calls[0]?.[1].totalAmount,3800); // 5,000 minus 200 in flight and 1,000 still deliverable.
  orders.live={...calls[0][1],id:'live',created:100,remainingAmount:3800};
  run(101);
  memory.colonies[b.room.name].industry.shipment.tick=200;
  run(200);
  assert.equal(memory.market.bid?.id,'live');assert.equal(calls.length,1);
});

test('inbound minerals reserve terminal capacity and their donor fee before an energy purchase',()=>{
  for(const [free,batch] of [[1000,0],[1600,500]]){
    const {a,b,memory,calls,run}=marketWorld();
    a.room.terminal.store=typedStore({energy:0},free);
    b.room.storage.store.energy=15210; // 100 reserved fee and 110 for another 100 energy.
    memory.colonies[b.room.name].industry.shipment={resource:'H',destination:a.room.name,amount:1000,tick:100};
    run(100);
    assert.equal(calls[0]?.[1].totalAmount || 0,batch);
  }
  const {a,b,memory,orders,calls,run}=marketWorld();
  a.room.terminal.store=typedStore({energy:0},1600);
  b.room.storage.store.energy=15100;
  memory.colonies[b.room.name].industry.shipment={resource:'H',destination:a.room.name,amount:1000,fee:100,tick:100};
  memory.market={bid:{room:a.room.name,id:'live',price:115,amount:700,tick:50},lastBuy:50};
  orders.live={id:'live',roomName:a.room.name,type:'buy',resourceType:'energy',price:115,remainingAmount:700};
  run(100);
  assert.deepEqual(calls,[['cancel','live']]); // Only 600 units of space remain for this open order.
});

test('market accounting keeps partial fills across resets and rolling transaction history',()=>{
  const {a,h,memory,run}=marketWorld();
  run(100);
  const bid=memory.market.bid;
  h.Game.market.orders.managed={...bid,resourceType:'energy',type:'buy',roomName:a.room.name,totalAmount:5000,id:'managed',created:100,remainingAmount:5000};
  run(101);
  const txs=h.Game.market.incomingTransactions;
  const outgoing=h.Game.market.outgoingTransactions;
  for(let tick=102;tick<=152;tick++){
    for(let fill=0;fill<3;fill++){
      txs.unshift({time:tick-1,from:'W8N1',to:a.room.name,resourceType:'energy',amount:1,order:{id:'managed',price:115,type:'buy'}});
      outgoing.unshift({time:tick-1,from:a.room.name,to:'W8N1',resourceType:'H',amount:1,order:{id:'mineral',price:200,type:'sell'}});
    }
    txs.splice(100);outgoing.splice(100);
    if(tick===145){memory.market=JSON.parse(JSON.stringify(memory.market));h.reset();}
    run(tick);
  }
  run(200);
  const totals=memory.colonies[a.room.name].tradeFlows;
  assert.equal(totals.energyIn,153);assert.equal(totals.creditsSpent,153*115);assert.equal(totals.creditsEarned,153*200);
});

test('mineral shipments charge fees only to energy above growth and claim bridge reserves',()=>{
  const {a,b,h,colonies,memory}=marketWorld(),sent=[];
  h.Game.time=100;
  const donor=memory.colonies[a.room.name],receiver=memory.colonies[b.room.name];
  donor.incomeBridge={mission:'conversion',amount:1000};
  a.room.terminal.store.energy=6000;a.room.terminal.store.H=1000;
  b.room.storage.store.energy=15000;
  donor.industry.stock.H=4000;receiver.industry.demand.H=4000;
  a.room.terminal.send=(resource,amount)=>{sent.push([resource,amount]);return 0;};
  h.load('industry.terminal').run(colonies,memory);
  assert.deepEqual(sent,[]);
  a.room.storage.store.energy+=40;
  h.load('industry.terminal').run(colonies,memory);
  assert.deepEqual(sent,[['H',400]]);
});

function terminalCapacityWorld(free, loads, queued, shipment=0){
  const w=marketWorld(),{a,b,h,memory}=w;
  const room=a.room, state=memory.colonies[room.name].industry;
  room.terminal.store=typedStore({energy:500},free+500);
  const job=(resource,amount)=>({from:room.storage.id,to:room.terminal.id,resource,amount});
  for(const [index,[resource,carried,assigned]] of loads.entries()){
    const c=h.addWorker(room,'courier'+index);
    c.memory.role='industryHauler';c.memory.industryJob=job(resource,assigned);
    c.store=typedStore({[resource]:carried},Math.max(assigned,carried));
  }
  if(queued)state.haul=job(...queued);
  b.room.storage.store.energy=15000;
  if(shipment){
    const fee=h.Game.market.calcTransactionCost(shipment,b.room.name,room.name);
    b.room.storage.store.energy+=fee;
    memory.colonies[b.room.name].industry.shipment={resource:'U',destination:room.name,amount:shipment,fee,tick:100};
  }
  return w;
}

test('new energy bids respect both loaded couriers and queued terminal deliveries',()=>{
  for(const [loads,queued] of [[[['H',1000,1000]],undefined],[[],['O',1000]]]){
    const {run,calls}=terminalCapacityWorld(1000,loads,queued);
    run(100);
    assert.deepEqual(calls,[]);
  }
  // The repeated H job covers the 300 already carried. O and the incoming shipment are separate.
  const {run,calls}=terminalCapacityWorld(1600,[['H',300,900],['O',200,200]],['H',500],100);
  run(100);
  assert.equal(calls[0]?.[1].totalAmount,800);
});

test('an existing energy bid may use exactly the capacity remaining after local deliveries',()=>{
  for(const tick of [100,105])for(const remaining of [800,801]){
    const {a,orders,memory,calls,run,h}=terminalCapacityWorld(1600,[['H',300,900],['O',200,200]],['H',500],100);
    memory.market={bid:{room:a.room.name,id:'bid',price:115,amount:1000,tick:50},lastBuy:50};
    orders.bid={id:'bid',roomName:a.room.name,type:'buy',resourceType:'energy',price:115,remainingAmount:remaining};
    h.reset();run(tick);
    assert.deepEqual(calls,remaining===800 ? [] : [['cancel','bid']]);
    assert.equal(!!memory.market.bid,remaining===800);
  }
});

test('a direct purchase and an internal send respect the same partially reserved terminal',()=>{
  for(const free of [800,1600]){
    const {a,book,calls,run}=terminalCapacityWorld(free,[['H',300,900],['O',200,200]],['H',500],100);
    book.push({id:'ask',roomName:'W5N2',type:'sell',resourceType:'energy',amount:2400,price:80});
    run(100);
    assert.deepEqual(calls,free===800 ? [] : [['deal','ask',800,a.room.name]]);
  }
  const {a,b,h,colonies,memory}=terminalCapacityWorld(1500,[['H',300,900],['O',200,200]],['H',500]);
  const origin=memory.colonies[b.room.name],sent=[];
  b.room.terminal.store.energy=3000;origin.industry.stock.energy=18000;
  b.room.terminal.send=(r,n,to)=>{sent.push([r,n,to]);return 0;};
  h.load('industry.terminal').run(colonies,memory);
  assert.deepEqual(sent,[['energy',800,a.room.name]]);
});

test('an assigned terminal energy pickup survives a junior pledge, reset and partial delivery',()=>{
 const h=harness(),{room}=h.addRoom('W5N1',{level:6}),col=h.load('colony.snapshot').create(room);
 room.storage={id:'bank',structureType:'storage',room,my:true,isActive:()=>true,store:typedStore({energy:101000},1000000)};
 room.terminal={id:'terminal',structureType:'terminal',room,my:true,isActive:()=>true,store:typedStore({energy:0},300000)};
 h.Game.getObjectById=id=>id==='bank'?room.storage:room.terminal;
 const mem=h.load('core.memory').initialize(),rec=mem.colonies[room.name]={budget:{reserveFloor:100000},investment:{remaining:2650},
  industry:{haul:{from:'bank',to:'terminal',resource:'energy',amount:900},stock:{},demand:{},transit:{}}};
 room.terminal.store.energy=400;
 h.reset();const live=h.Memory.enclave.colonies[room.name],sys=h.load('industry.local');
 sys.run(col,live,h.Memory.enclave,new Set());
 assert.equal(live.industry.haul?.amount,900);
 sys.haul(col,live,h.Memory.enclave,new Set());
 assert.equal(live.industry.haul.from,'bank','a funded assignment survives an unstaffed pass');
 const c=h.addWorker(room,'runner');c.memory.role='industryHauler';
 const jobs=new Map([['pickup:bank',200]]);
 sys.haul(col,live,h.Memory.enclave,new Set(),jobs);
 assert.equal(c.calls.at(-1)?.action,'withdraw');assert.equal(c.calls.at(-1).amount,50);
 assert.equal(h.load('economy.investment').progress(room,live,2650,jobs).available,0);
 room.terminal.store.energy=450;room.storage.store.energy-=50;h.Game.time++;
 sys.run(col,live,h.Memory.enclave,new Set());assert.equal(live.industry.haul.amount,850);
 room.terminal.store.energy=1300;h.Game.time++;sys.run(col,live,h.Memory.enclave,new Set());
 assert.equal(live.industry.haul,undefined);
});

test('a funded extractor retains its pledge on CPU and placement deferrals across reset',()=>{
 const h=harness(),{room}=h.addRoom('W5N1',{level:6}),C=h.constants;
 C.CONTROLLER_STRUCTURES.link[6]=0;C.CONTROLLER_STRUCTURES.extractor[6]=1;C.CONSTRUCTION_COST.extractor=5000;
 const b={type:'extractor',x:14,y:20};
 room.storage={store:{energy:105000}};
 const mem=h.load('core.memory').initialize();
 mem.colonies[room.name]={budget:{reserveFloor:100000},perimeter:{version:2,tiles:[],inside:[1014]},
  mature:{version:2,status:'RESERVED',policyKey:h.load('planning.mature').policyKey(),buildings:[b]},
  industryProject:{type:'extractor',cost:5000,requiredStorage:105000},investment:{remaining:2650}};
 const rec=()=>h.Memory.enclave.colonies[room.name];
 const run=allowed=>h.load('planning.bootstrap').run(h.load('colony.snapshot').create(room),rec(),()=>allowed);
 run(false);assert.equal(rec().industryProject?.cost,5000);h.reset();
 room.createConstructionSite=()=>-8;run(true);assert.equal(rec().industryProject?.cost,5000);
 rec().perimeter.inside=[];run(true);
 assert.equal(rec().planning,'INDUSTRY_INVALID_RESERVATION_extractor');
 assert.equal(rec().industryProject,undefined);
 room.storage.store.energy+=2650; // Finance the new proposal after cancellation.
 rec().perimeter.inside=[1014];room.createConstructionSite=()=>0;run(true);assert.equal(rec().industryProject,undefined);
});

function assignedEnergyWorld(stored=101000, available=0){
 const h=harness(),{room}=h.addRoom('W5N1',{level:6}),col=h.load('colony.snapshot').create(room);
 room.energyCapacityAvailable=800;room.energyAvailable=800;
 room.storage={id:'bank',structureType:'storage',my:true,room,isActive:()=>true,store:typedStore({energy:stored},1000000)};
 room.terminal={id:'terminal',structureType:'terminal',my:true,room,isActive:()=>true,store:typedStore({energy:available},300000)};
 h.Game.getObjectById=id=>[room.storage,room.terminal,...Object.values(h.Game.creeps)].find(o=>o.id===id);
 const m=h.load('core.memory').initialize();
 m.colonies[room.name]={budget:{reserveFloor:100000},investment:{remaining:2650},industry:{stock:{},demand:{},transit:{},
  haul:{from:'bank',to:'terminal',resource:'energy',amount:900,targetEnergy:available+900}}};
 const rec=()=>h.Memory.enclave.colonies[room.name],local=()=>h.load('industry.local');
 const snapshot=()=>local().run(col,rec(),h.Memory.enclave,new Set());
 const haul=()=>local().haul(col,rec(),h.Memory.enclave,new Set());
 const cash=()=>h.load('economy.investment').startupCash(room,rec());
 return {h,room,col,rec,local,snapshot,haul,cash};
}
test('temporary terminal occupancy preserves the assigned cash but caps each pickup',()=>{
 const w=assignedEnergyWorld(),c=w.h.addWorker(w.room,'haul');c.memory.role='industryHauler';
 for(const free of [10,0,900]){
  w.room.terminal.store=typedStore({energy:0},free);w.snapshot();assert.equal(w.rec().industry.haul?.amount,900);
  assert.equal(w.cash(),100);
  c.calls=[];w.haul();assert.equal(c.calls.find(a=>a.action==='withdraw')?.amount || 0,Math.min(50,free));
  w.h.reset();w.h.Game.time++;
 }
});
test('early financial arbitration sees a settled terminal delivery before the industry pass',()=>{
 const w=assignedEnergyWorld(102650);w.room.terminal.store.energy=900;w.h.reset();
 assert.equal(w.cash(),2650);assert.equal(w.rec().industry.haul.amount,900);
});
for(const settled of [350,900])test('legacy pickup reconciles matched delivery of '+settled+' exactly once',()=>{
 const w=assignedEnergyWorld(102650),job=w.rec().industry.haul;delete job.targetEnergy;
 const c=w.h.addWorker(w.room,'courier');Object.assign(c.memory,{role:'industryHauler',industryJob:{...job}});
 w.room.terminal.store.energy=settled;
 w.room.getEventLog=()=>[{event:12,objectId:c.id,data:{targetId:'terminal',resourceType:'energy',amount:settled}},
  {event:12,objectId:'someoneElse',data:{targetId:'terminal',resourceType:'energy',amount:77}}];
 w.h.reset();assert.equal(w.cash(),1750+settled);
 w.snapshot();w.snapshot();assert.equal(w.rec().industry.haul?.amount || 0,900-settled);
 assert.equal(w.cash(),1750+settled);
});
test('market staging expiry releases only the uncollected leg',()=>{
 const w=assignedEnergyWorld(101000);delete w.rec().industry.haul;delete w.rec().investment;
 w.rec().industry.marketStage={resource:'energy',amount:900,until:w.h.Game.time};
 w.haul();assert.equal(w.rec().industry.haul.amount,900);
 const c=w.h.addWorker(w.room,'inbound',50);
 Object.assign(c.memory,{role:'industryHauler',industryJob:{...w.rec().industry.haul}});
 w.h.Game.time++;w.h.reset();w.rec().investment={remaining:2650};w.snapshot();w.haul();
 assert.equal(w.rec().industry.haul,undefined);assert.equal(w.cash(),1000);
 assert.equal(c.calls.at(-1)?.target,w.room.terminal);
});
test('an empty staffed courier can recover terminal cash when outbound storage funds disappear',()=>{
 const w=assignedEnergyWorld(99500,800),c=w.h.addWorker(w.room,'runner');c.memory.role='industryHauler';
 w.h.reset();w.snapshot();w.haul();
 assert.equal(c.calls.find(a=>a.action==='withdraw')?.target,w.room.terminal);
 assert.equal(w.rec().industry.haul.from,'terminal');
});
test('an unstaffed funded delivery can finance its minimum courier without spending the funds twice',()=>{
 const w=assignedEnergyWorld(100900);w.h.reset();w.snapshot();w.haul();
 const req=w.local().request(w.col,w.rec());
 assert.equal(req?.role,'industryHauler');assert.deepEqual(Array.from(req.body),['carry','move']);
 w.h.addWorker(w.room,'local-a');w.h.addWorker(w.room,'local-b');
 w.h.load('economy.production').request=()=>req;
 Object.defineProperty(w.room.storage.store,'getUsedCapacity',{value:()=>w.room.storage.store.energy});
 const run=()=>w.h.load('economy.spawn').run(w.h.load('colony.snapshot').create(w.room),w.h.Memory.enclave,w.rec());
 w.col.spawns[0].result=-6;run();assert.equal(w.rec().industry.haul.amount,900);
 w.col.spawns[0].result=0;run();assert.equal(w.rec().industry.haul.amount,800);
 assert.equal(w.rec().spawnRefill.amount,100);assert.equal(w.cash(),0);
 w.h.reset();assert.equal(w.rec().industry.haul.amount,800);
});

test('staged energy and its fee belong to their intended shipment through reset',()=>{
 const w=marketWorld(),{h,a,b,memory,colonies}=w;
 const src=memory.colonies[a.room.name],dst=memory.colonies[b.room.name];
 a.room.storage.structureType='storage';a.room.terminal.structureType='terminal';
 src.growth.extra=0;src.budget.reserveFloor=100000;
 a.room.storage.store.energy=100900;src.industry.stock.energy=100900;
 b.room.storage.store.energy=0;dst.industry.stock.energy=0;
 h.load('industry.terminal').run(colonies,memory);
 assert.equal(src.industry.haul?.amount,900);
 a.room.storage.store.energy=100000;a.room.terminal.store.energy=900;
 src.investment={remaining:2650};
 const restored=JSON.parse(JSON.stringify(memory)),col=h.load('colony.snapshot').create(a.room);
 const send=[];a.room.terminal.send=(...args)=>{send.push(args);return 0;};
 h.reset();h.Game.time++;
 h.load('industry.local').run(col,restored.colonies[a.room.name],restored,new Set());
 h.load('industry.terminal').run(colonies,restored);
 assert.deepEqual(send[0]?.slice(0,3),['energy',818,b.room.name]);
 assert.equal(restored.colonies[a.room.name].industry.staging,undefined);
});

test('a changed market stage releases the old storage energy before arbitration',()=>{
 const w=assignedEnergyWorld();Object.assign(w.rec().industry.haul,{market:true});
 w.rec().industry.marketStage={resource:'H',amount:900,until:w.h.Game.time+100};
 assert.equal(w.cash(),1000);w.snapshot();assert.equal(w.rec().industry.haul,undefined);
});
test('a donor below its operating floor can recover a completed outbound stage',()=>{
 const w=marketWorld(),{a,b,memory,colonies,h}=w,src=memory.colonies[a.room.name];
 a.room.storage.store.energy=9900;a.room.terminal.store.energy=900;b.room.storage.store.energy=0;
 src.industry.staging={destination:b.room.name,resource:'energy',amount:818,energy:900};
 h.load('industry.terminal').run(colonies,memory);
 assert.equal(src.industry.staging,undefined);
 h.load('industry.local').haul(colonies[0],src,memory,new Set());
 assert.equal(src.industry.haul?.from,a.room.terminal.id);
});

for(const status of ['NO_SPACE_terminal','FINAL_ACCESS_FAILED','NO_ROOM_FOR_TEN_LABS','FIXED_MINERAL_CLEARANCE_REQUIRED',
 'EXISTING_LABS_NEED_LAYOUT_REVIEW','RESERVING','RESERVING_LABS','RESERVED'])test('saved construction pledge after planner outcome '+status,()=>{
 const h=harness(),{room}=h.addRoom('W5N1',{level:6});
 room.storage={store:{energy:105000}};h.constants.CONTROLLER_STRUCTURES.extractor[6]=1;
 const m=h.load('core.memory').initialize();
 m.colonies[room.name]={budget:{reserveFloor:100000,industryBacklog:200},mature:{status},
   industryProject:{type:'extractor',cost:5000}};
 h.reset();const record=h.Memory.enclave.colonies[room.name],col=h.load('colony.snapshot').create(room);
 col.sites=Array(3).fill({structureType:'road',pos:room.getPositionAt(20,20)});
 h.load('planning.bootstrap').run(col,record,()=>false);
 assert.equal(record.planning,'CONSTRUCTION_BACKLOG');
 const waiting=['RESERVING','RESERVING_LABS','RESERVED'].includes(status);
 assert.equal(record.industryProject?.cost,waiting?5000:undefined);
 assert.equal(h.load('industry.stock').spendable(record,room),waiting?0:4800);
});

test('renewal of an adopted mature plan releases a failed construction pledge on the planning tick',()=>{
 const h=harness(),{room}=h.addRoom('W5N1',{level:6}),col=h.load('colony.snapshot').create(room);
 const record={perimeter:{version:2,tiles:[],inside:[]},mature:{status:'RESERVED',policyKey:'old'},
   industryProject:{type:'extractor',cost:5000}};
 const run=allow=>h.load('planning.envelope').run(col,record,()=>allow);
 run(false);assert.equal(record.mature.status,'RESERVING');assert.equal(record.industryProject.cost,5000);
 run(true);assert.equal(record.mature.status,'NO_ROOM_FOR_TEN_LABS');assert.equal(record.industryProject,undefined);
});

test('a terminal stage covers its intended buyer while the market covers an unrelated shortage',()=>{
 const {h,a,b,colonies,memory,calls,run}=marketWorld(['W5N1','W6N1','W7N1']);
 const dest=colonies[2].room,donor=memory.colonies[b.room.name];
 a.room.storage.store.energy=14500;b.room.storage.store.energy=15000;dest.storage.store.energy=14182;
 b.room.terminal.store.energy=900;b.room.terminal.cooldown=5;
 donor.industry.staging={destination:dest.name,resource:'energy',amount:818,energy:900};
 h.reset();run(100);
 assert.deepEqual(calls.map(([,bid])=>[bid.roomName,bid.totalAmount]),[[a.room.name,500]]);
});

test('a lost courier cannot strand an otherwise deliverable partial energy shipment',()=>{
 const {h,a,b,colonies,memory}=marketWorld(),src=memory.colonies[a.room.name],dest=memory.colonies[b.room.name];
 a.room.storage.structureType='storage';a.room.terminal.structureType='terminal';
 src.growth.extra=0;src.budget.reserveFloor=100000;
 a.room.storage.store.energy=100050;a.room.terminal.store.energy=850;
 src.industry.stock.energy=100900;b.room.storage.store.energy=0;dest.industry.stock.energy=0;
 src.industry.staging={destination:b.room.name,resource:'energy',amount:818,energy:900};
 src.industry.haul={from:a.room.storage.id,to:a.room.terminal.id,resource:'energy',amount:50,targetEnergy:900};
 let result=-11;const sent=[];a.room.terminal.send=(...args)=>{sent.push(args);return result;};
 h.reset();
 const dispatch=()=>h.load('industry.terminal').run(colonies,memory);
 const courier=h.addWorker(a.room,'courier');courier.memory.role='industryHauler';
 dispatch();assert.equal(sent.length,0);
 delete h.Game.creeps[courier.name];a.room.storage.store.energy+=50;h.Game.time++;
 assert.equal(h.load('industry.local').request(colonies[0],src)?.role,'industryHauler');
 dispatch();assert.equal(sent.length,0);
 a.room.storage.store.energy-=50;h.Game.time++;
 assert.equal(h.load('industry.local').request(colonies[0],src),null);
 dispatch();assert.deepEqual(sent[0]?.slice(0,3),['energy',772,b.room.name]);
 assert.equal(src.industry.staging.energy,900);assert.equal(src.industry.haul.amount,50);
 result=0;h.Game.time++;dispatch();dispatch();
 assert.equal(sent.length,2);assert.deepEqual(sent[1]?.slice(0,3),['energy',772,b.room.name]);
 assert.equal(src.industry.shipment.fee,78);
 assert.equal(src.industry.staging,undefined);assert.equal(src.industry.haul,undefined);
});

test('fees staged for a mineral cannot cover an energy shortage',()=>{
 const {a,b,colonies,memory,calls,run}=marketWorld(['W5N1','W6N1','W7N1']),dest=colonies[2].room;
 a.room.storage.store.energy=14500;b.room.storage.store.energy=15000;dest.storage.store.energy=15000;
 b.room.terminal.store.energy=100;b.room.terminal.cooldown=5;
 memory.colonies[b.room.name].industry.staging={destination:dest.name,resource:'H',amount:1000,energy:100};
 run(100);assert.equal(calls[0]?.[1].totalAmount,500);
});

for(const [label,dead,live,legacy] of [
 ['partial',350,0,true],['complete',900,0,true],['two expired and one live',450,300,true],
 ['already migrated',350,0,false],['no matching receipt',0,0,true]
])test('a last-tick courier transfer reconciles the '+label+' terminal job before Memory cleanup',()=>{
 const w=assignedEnergyWorld(102650,17),job=w.rec().industry.haul;
 if(legacy)delete job.targetEnergy;
 const tombstones=[],events=[];
 function transfer(name,amount,expired,trip=job){
  const c=w.h.addWorker(w.room,name);
  Object.assign(c.memory,{role:'industryHauler',home:w.room.name,industryJob:{...trip,amount}});
  events.push({event:12,objectId:c.id,data:{targetId:'terminal',resourceType:'energy',amount}});
  if(expired){
   delete w.h.Game.creeps[name];tombstones.push({deathTime:w.h.Game.time,creep:{id:c.id,name,my:true}});
  }
 }
 transfer('last',Math.min(350,dead),true);
 if(dead>350)transfer('second',dead-350,true);
 if(live)transfer('survivor',live,false);
 transfer('other-job',23,true,{...job,from:'other-storage'});
 events.push({event:12,objectId:'stranger',data:{targetId:'terminal',resourceType:'energy',amount:29}});
 w.room.terminal.store.energy+=dead+live+(legacy?52:0);
 w.room.getEventLog=()=>events;
 const find=w.room.find.bind(w.room);w.room.find=t=>t===w.h.constants.FIND_TOMBSTONES?tombstones:find(t);
 w.h.Game.time++;w.h.reset();
 const init=()=>w.h.load('core.memory').initialize();
 init();init();assert.equal(w.h.Memory.creeps.last,undefined);
 assert.equal(w.cash(),1750+dead+live);
 w.snapshot();w.snapshot();assert.equal(w.rec().industry.haul?.amount || 0,900-dead-live);
 w.h.reset();init();assert.equal(w.cash(),1750+dead+live);
});
