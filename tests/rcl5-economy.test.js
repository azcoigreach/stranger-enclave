'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness,position,store}=require('./harness');
function world() {
 const h=harness(),home=h.addRoom('E23S47',{level:5});home.room.energyAvailable=home.room.energyCapacityAvailable=1800;
 const at=(x,y)=>position(x,y,home.room.name),structures=home.objects[h.constants.FIND_STRUCTURES];
 const bank={id:'bank',my:true,structureType:'storage',pos:at(24,24),store:store(220000,1000000)};
 home.room.storage=bank;structures.push(bank);
 const memory=h.load('core.memory').initialize(),record=memory.colonies[home.room.name]={level:5,reason:'TEST',staffing:{requiredWorkerWork:15}};
 const colony=()=>h.load('colony.snapshot').create(home.room);
 const barrier=(id,type,hits,x=30,y=30)=>{const s={id,structureType:type,my:true,hits,hitsMax:10000000,pos:at(x,y)};structures.push(s);return s;};
 const engineer=(name,energy=0)=>{const c=h.addWorker(home.room,name,energy);c.memory.role='engineer';return c;};
 const link=(id,x,y,energy=0)=>{const s={id,my:true,structureType:'link',pos:at(x,y),store:store(energy,800),cooldown:0,calls:[],transferEnergy(t,a){this.calls.push({target:t,amount:a});return 0;}};structures.push(s);return s;};
 return {h,...home,at,bank,record,memory,colony,barrier,engineer,link};
}
test('defense budget accounts for rampart decay and grows remote demand with fortification work',()=>{
 const {h,colony,record,barrier,bank,room}=world(),budget=h.load('economy.budget');
 for(let i=0;i<5;i++){const c=h.addWorker(room,`worker${i}`);c.body=Array(3).fill(['work','carry','move']).flat().map(type=>({type,hits:100}));}
 for(let i=0;i<2;i++){const c=h.addWorker(room,`haul${i}`);c.memory.role='hauler';c.body=Array(10).fill(['carry','move']).flat().map(type=>({type,hits:100}));}
 budget.update(colony(),record);const idle=record.budget;
 for(let i=0;i<40;i++)barrier(`wall${i}`,'constructedWall',1);
 for(let i=0;i<4;i++)barrier(`gate${i}`,'rampart',1,31+i,31);
 budget.update(colony(),record);const work=record.budget;
 assert.equal(work.rampartUpkeep,0.12);assert.equal(work.fortificationHits,1000000);
 assert.equal(work.desiredEngineerWork,15);assert.ok(work.engineerWork>0 && work.engineerWork<=15);assert.ok(work.remoteTarget>idle.remoteTarget);
 assert.ok(work.remoteTarget<=4);assert.equal(work.reserveFloor,50000);
 bank.store.energy=17000;budget.update(colony(),record);assert.equal(record.budget.engineerWork,1);
 assert.equal(record.budget.reason,'RESERVE_RECOVERY');assert.ok(record.budget.recovery.desired>0);assert.equal(record.budget.reserveRecovery,0);assert.equal(record.budget.recovery.reason,'OBSERVING_SURPLUS');
 for(const s of colony().structures)if(s.structureType==='rampart')s.hits=100000;
 budget.update(colony(),record);assert.equal(record.budget.engineerWork,0);
});
test('engineers save fragile ramparts before sites and retain a wall target through memory reset',()=>{
 const {h,colony,record,barrier,engineer,memory,objects,room}=world();
 const wall=barrier('wall','constructedWall',10000),gate=barrier('gate','rampart',1),c=engineer('engineer',50);
 objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[{id:'site',structureType:'extension',pos:position(20,21,room.name),progress:0,progressTotal:3000}];
 h.load('economy.budget').update(colony(),record);
 const run=()=>h.load('economy.engineer').run(c,colony(),h.Memory.enclave.block,new Map());
 run();assert.equal(c.calls[0].action,'repair');assert.equal(c.calls[0].target,gate);
 gate.hits=100000;c.calls=[];run();assert.equal(c.calls[0].action,'build');
 objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[];c.calls=[];run();assert.equal(c.memory.workTarget,wall.id);
 barrier('new-wall','constructedWall',9000);h.reset();c.calls=[];run();assert.equal(c.calls[0].target,wall);
});
test('engineer storage withdrawals share reservations and routine repairs pause at reserve floor',()=>{
 const {h,colony,record,barrier,engineer,memory,bank}=world();barrier('wall','constructedWall',1000);
 h.load('economy.budget').update(colony(),record);bank.store.energy=record.budget.reserveFloor+25;
 const a=engineer('a'),b=engineer('b'),reservations=new Map();
 const run=c=>h.load('economy.engineer').run(c,colony(),memory.block,reservations);
 run(a);run(b);assert.equal(a.calls[0].amount,25);assert.equal(b.calls.length,0);assert.equal(b.memory.task,'ENGINEER_RESERVE_PAUSE');
 barrier('gate','rampart',1);run(b);assert.equal(b.calls[0].action,'withdraw');
});
test('tower attacks beat emergency repairs and repairs retain a tower energy reserve',()=>{
 const {h,colony,barrier,objects}=world(),gate=barrier('gate','rampart',1),calls=[];
 const tower={id:'tower',my:true,structureType:'tower',store:store(1000,1000),attack:t=>calls.push(['attack',t.id]),repair:t=>calls.push(['repair',t.id])};
 objects[h.constants.FIND_STRUCTURES].push(tower);
 h.load('defense.basic').run(colony());assert.deepEqual(calls,[['repair','gate']]);
 calls.length=0;objects[h.constants.FIND_HOSTILE_CREEPS]=[{id:'enemy',hits:100}];h.load('defense.basic').run(colony());assert.deepEqual(calls,[['attack','enemy']]);
 calls.length=0;objects[h.constants.FIND_HOSTILE_CREEPS]=[];tower.store.energy=499;h.load('defense.basic').run(colony());assert.equal(calls.length,0);
});
test('link transfer respects cooldown, receiver capacity, and survives serialized plan reset',()=>{
 const {h,colony,record,link,room}=world(),hub=link('hub',24,23,800),receiver=link('receiver',11,10,700);
 record.links={hub:{x:24,y:23},controller:{x:11,y:10},status:'BUILT'};
 h.load('economy.links').run(colony(),record);assert.equal(hub.calls[0].amount,100);assert.equal(hub.calls[0].target,receiver);
 hub.calls=[];hub.cooldown=1;h.load('economy.links').run(colony(),record);assert.equal(hub.calls.length,0);
 hub.cooldown=0;receiver.store.energy=800;h.load('economy.links').run(colony(),record);assert.equal(hub.calls.length,0);
 h.reset();receiver.store.energy=0;h.load('economy.links').run(colony(),h.Memory.enclave.colonies[room.name]);assert.equal(hub.calls[0].amount,800);
});
test('distributor supplies hub after spawn demand; adjacent workers withdraw receiver energy once',()=>{
 const {h,colony,record,link,room,spawn,memory,at}=world(),hub=link('hub',24,23),receiver=link('receiver',11,10,80);
 record.links={hub:{x:24,y:23},controller:{x:11,y:10},status:'BUILT'};
 const distributor=h.addWorker(room,'distributor',50);distributor.memory.role='distributor';
 const run=()=>h.load('economy.hauler').run(distributor,colony(),memory.block,new Map());
 run();assert.equal(distributor.calls[0].target,hub);
 spawn.store.energy=0;distributor.calls=[];run();assert.equal(distributor.calls[0].target,spawn);
 spawn.store.energy=300;
 for(const role of ['miner','hauler']){const c=h.addWorker(room,role);c.memory.role=role;}
 h.load('economy.stations').forWorker=()=>null;
 const a=h.addWorker(room,'a'),b=h.addWorker(room,'b');a.pos=at(11,11);b.pos=at(12,10);
 const reservations=new Map();h.load('economy.worker').run(a,colony(),memory.block,reservations);h.load('economy.worker').run(b,colony(),memory.block,reservations);
 assert.equal(a.memory.task,'LINK_WITHDRAW');assert.equal(a.calls[0].amount,50);assert.equal(b.calls[0].amount,30);
});
test('RCL5 link planner places at most two links and checks their combined access',()=>{
 const {h,colony,record,room,controller,link}=world();let combined=false;
 const legal=(c,x,y)=>{if(c.sites.some(s=>s.structureType==='link'))combined=true;return true;};
 controller.level=4;assert.equal(h.load('planning.links').run(colony(),record,legal,()=>true),false);
 controller.level=5;h.load('planning.links').run(colony(),record,legal,()=>true);assert.equal(room.siteCalls.length,1);assert.ok(combined);
 const p=room.siteCalls[0];link('hub',p.x,p.y);h.load('planning.links').run(colony(),record,legal,()=>true);
 const q=room.siteCalls[1];link('receiver',q.x,q.y);h.load('planning.links').run(colony(),record,legal,()=>true);
 assert.equal(room.siteCalls.length,2);assert.equal(record.links.status,'BUILT');
});
test('engineering spawn demand counts pending WORK and preserves emergency source hauling priority',()=>{
 const {h,colony,record,engineer}=world();record.budget={engineerWork:5};
 const plan={sources:[],workerWork:0};const req=()=>h.load('economy.production').request(colony(),plan);
 // Cover the distributor before checking engineer requests.
 const distributor=engineer('distributor');distributor.memory.role='distributor';
 assert.equal(req().role,'engineer');assert.equal(req().body.filter(p=>p==='work').length,5);
 const c=engineer('engineer');c.body=Array.from({length:5},()=>({type:'work',hits:100}));c.spawning=true;
 assert.equal(req(),null);
 plan.sources=[{id:'source',reachable:true,work:5,carry:4,travel:10,slots:1}];
 const miner=engineer('miner');miner.memory.role='miner';miner.memory.sourceId='source';miner.body=Array.from({length:5},()=>({type:'work',hits:100}));
 assert.equal(req().role,'hauler');
});
test('reserve trend and budget output match across memory serialization and global resets',()=>{
 const run=reset=>{const {h,colony,record,bank,room}=world();const trace=[];
 for(let i=0;i<4;i++){h.Game.time=1+i*500;bank.store.energy-=1000;if(reset)h.reset();h.load('economy.budget').update(colony(),h.Memory.enclave.colonies[room.name]);trace.push(JSON.parse(JSON.stringify(h.Memory.enclave.colonies[room.name].budget)));}return trace;};
 assert.deepEqual(run(false),run(true));assert.equal(run(false)[3].stockDeltaPerTick,-2);
});

test('engineers bring every new wall to a minimum tier before deeply fortifying one wall',()=>{
 const {h,colony,record,barrier,engineer,memory}=world();
 const a=barrier('a','constructedWall',4999),b=barrier('b','constructedWall',1),c=engineer('engineer',50);
 c.memory.workTarget=a.id;h.load('economy.budget').update(colony(),record);
 const run=()=>h.load('economy.engineer').run(c,colony(),memory.block,new Map());
 run();assert.equal(c.calls[0].target,a);a.hits=5000;c.calls=[];run();assert.equal(c.calls[0].target,b);
 b.hits=5000;c.calls=[];run();assert.equal(c.calls[0].target,b); // Continue to the next common tier.
});

test('indestructible system walls never poison defense budgets or become engineer targets',()=>{
 const {h,colony,record,barrier,engineer,memory}=world();
 const system=barrier('system','constructedWall',undefined);delete system.hits;delete system.hitsMax;
 const wall=barrier('normal','constructedWall',1000),c=engineer('engineer',50);
 h.load('economy.budget').update(colony(),record);assert.ok(Number.isFinite(record.budget.fortificationEnergy));
 h.load('economy.engineer').run(c,colony(),memory.block,new Map());assert.equal(c.calls[0].target,wall);
});

test('empty upgraders approach the receiver and do not bounce back to their station before withdrawing',()=>{
 const {h,colony,record,link,room,memory,at}=world();link('hub',24,23,800);const receiver=link('receiver',11,10,800);
 record.links={hub:{x:24,y:23},controller:{x:11,y:10},status:'BUILT'};
 for(const role of ['miner','hauler']){const c=h.addWorker(room,role);c.memory.role=role;}
 const c=h.addWorker(room,'consumer');c.pos=at(12,12);c.actionResults.withdraw=-9;
 h.load('economy.stations').forWorker=()=>at(12,12);
 const run=()=>h.load('economy.worker').run(c,colony(),memory.block,new Map());
 run();assert.equal(c.memory.task,'LINK_WITHDRAW');assert.equal(c.calls[0].action,'withdraw');assert.equal(c.calls[0].target,receiver);
 c.pos=at(11,11);c.calls=[];c.actionResults.withdraw=0;run();assert.equal(c.calls[0].action,'withdraw');assert.ok(!c.calls.some(a=>a.action==='move'));
});

test('new engineers can sustain loaded movement on plains within the available spawn budget',()=>{
 for(const capacity of [300,550,800,1800]){
  const {h,colony,record,engineer,room}=world();room.energyCapacityAvailable=capacity;record.budget={engineerWork:5};
  engineer('distributor').memory.role='distributor';
  const request=h.load('economy.production').request(colony(),{sources:[],workerWork:0});assert.equal(request.role,'engineer');
  const count=part=>request.body.filter(p=>p===part).length;
  const loadedWeight=count('work')+count('carry'),recovery=count('move')*2;
  assert.ok(recovery>=loadedWeight*2,`loaded plains movement at capacity ${capacity}`);
  assert.ok(count('work')>0 && count('work')<=5);assert.equal(count('carry'),count('work'));
  assert.ok(request.body.reduce((sum,p)=>sum+h.constants.BODYPART_COST[p],0)<=capacity);
 }
});

test('busy spawn deficits cannot indefinitely starve the controller link distributor',()=>{
 for(const reset of [false,true]){
  const w=world(),hub=w.link('hub',24,23),receiver=w.link('receiver',11,10);
  w.record.links={hub:{x:24,y:23},controller:{x:11,y:10},status:'BUILT'};
  w.spawn.spawning={name:'replacement'};w.spawn.store.energy=0;w.room.energyAvailable=0;
  const carrier=w.h.addWorker(w.room,'carrier',50);carrier.memory.role='hauler';carrier.memory.sourceId=w.objects[w.h.constants.FIND_SOURCES][0].id;
  const d=w.h.addWorker(w.room,'distributor',50);d.memory.role='distributor';
  if(reset)w.h.reset();
  const run=()=>w.h.load('economy.hauler').run(d,w.colony(),w.h.Memory.enclave.block,new Map());
  run();assert.equal(d.calls[0].target,hub);
  hub.store.energy=300;receiver.store.energy=200;if(reset)w.h.reset();d.calls=[];run();assert.equal(d.calls[0].target,hub,'complete a buffer refill instead of oscillating between priorities');
  receiver.store.energy=600;d.calls=[];run();assert.equal(d.calls[0].target,w.spawn,'resume ordinary logistics once the combined buffer is ready');
 }
});
test('link service yields to spawn recovery, tower emergencies, low reserves and missing source haulers',()=>{
 for(const condition of ['idleSpawn','tower','hostiles','reserve','noHauler','noReceiver']){
  const w=world(),hub=w.link('hub',24,23),receiver=w.link('receiver',11,10);
  w.record.links={hub:{x:24,y:23},controller:{x:11,y:10},status:'BUILT'};
  w.spawn.spawning={name:'replacement'};w.spawn.store.energy=0;w.room.energyAvailable=0;
  const c=w.h.addWorker(w.room,'carrier',50);c.memory.role='hauler';
  const d=w.h.addWorker(w.room,'distributor',50);d.memory.role='distributor';d.memory.feedingLink=true;
  if(condition==='idleSpawn')w.spawn.spawning=null;
  if(condition==='noHauler')delete w.h.Game.creeps[c.name];
  if(condition==='reserve')w.bank.store.energy=0;
  if(condition==='noReceiver')receiver.my=false;
  if(condition==='tower'||condition==='hostiles'){
   w.objects[w.h.constants.FIND_STRUCTURES].push({id:'tower',my:true,structureType:'tower',pos:w.at(26,25),store:store(condition==='tower'?100:900,1000)});
   if(condition==='hostiles')w.objects[w.h.constants.FIND_HOSTILE_CREEPS]=[{id:'enemy'}];
  }
  w.h.load('economy.hauler').run(d,w.colony(),w.memory.block,new Map());assert.notEqual(d.calls[0].target,hub,condition);
 }
});


test('source haulers still refill the spawn while distributors share link delivery reservations',()=>{
 const w=world(),hub=w.link('hub',24,23);w.link('receiver',11,10);
 w.record.links={hub:{x:24,y:23},controller:{x:11,y:10},status:'BUILT'};
 w.spawn.spawning={name:'replacement'};w.spawn.store.energy=0;w.room.energyAvailable=0;
 const carrier=w.h.addWorker(w.room,'carrier',50);carrier.memory.role='hauler';carrier.memory.sourceId=w.objects[w.h.constants.FIND_SOURCES][0].id;
 const a=w.h.addWorker(w.room,'a',500),b=w.h.addWorker(w.room,'b',500);a.memory.role=b.memory.role='distributor';a.store=store(500,500);b.store=store(500,500);
 const jobs=new Map(),run=c=>w.h.load('economy.hauler').run(c,w.colony(),w.memory.block,jobs);
 run(a);run(b);assert.equal(a.calls[0].target,hub);assert.equal(a.calls[0].amount,500);assert.equal(b.calls[0].amount,300);
 run(carrier);assert.equal(carrier.calls[0].target,w.spawn);
});

test('below reserve only the distributor withdraws for the controller link',()=>{
 const w=world(),hub=w.link('hub',24,23);
 w.link('receiver',11,10);w.bank.store.energy=3000;
 w.record.budget={reserveFloor:50000};
 const d=w.h.addWorker(w.room,'distributor');d.memory.role='distributor';
 const run=c=>w.h.load('economy.hauler').run(c,w.colony(),w.memory.block,new Map());
 run(d);assert.ok(d.calls.some(call=>call.action==='withdraw' && call.target===w.bank));
 const haul=w.h.addWorker(w.room,'source-hauler',50);
 Object.assign(haul.memory,{role:'hauler',sourceId:w.colony().sources[0].id});
 run(haul);assert.equal(haul.calls[0].target,w.bank);
 d.spawning=true;w.bank.store.energy=51000;haul.calls=[];run(haul);assert.equal(haul.calls[0].target,hub);
});

test('reserve recovery reduces replacement WORK and retains essential construction capacity',()=>{
 const w=world(),plan=()=>w.h.load('economy.demand').plan(w.colony(),w.record);
 w.record.budget={reserveFloor:50000};w.bank.store.energy=0;
 assert.equal(plan().workerWork,4);
 w.objects[w.h.constants.FIND_MY_CONSTRUCTION_SITES]=[{structureType:'extension',pos:w.at(33,30)}];
 assert.ok(plan().workerWork>4);
 w.objects[w.h.constants.FIND_MY_CONSTRUCTION_SITES].pop();w.bank.store.energy=51000;
 assert.ok(plan().workerWork>4);
});

test('below reserve the distributor uses the storage hub and ignores hungry workers on both sides of reset',()=>{
  const w=world(), hub=w.link('hub',24,23), receiver=w.link('receiver',11,10);
  w.bank.store.energy=7000;w.record.budget={reserveFloor:50000};
  const worker=w.h.addWorker(w.room,'upgrader');worker.pos=w.at(11,11);
  const d=w.h.addWorker(w.room,'distributor',50);d.memory.role='distributor';
  const run=()=>w.h.load('economy.hauler').run(d,w.colony(),w.h.Memory.enclave.block,new Map());
  run();assert.equal(d.calls[0].target,hub);
  hub.store.energy=800;receiver.store.energy=0;d.calls=[];w.h.reset();run();
  assert.equal(d.memory.task,'DISTRIBUTOR_WAIT_DEMAND');
  assert.ok(!d.calls.some(c=>c.action==='transfer'));
  d.store.energy=0;d.calls=[];run();assert.ok(!d.calls.some(c=>c.action==='withdraw'));
});

test('during reserve recovery only funded workers consume the controller link until a downgrade emergency',()=>{
  const w=world();w.link('hub',24,23);const receiver=w.link('receiver',11,10,800);
  w.bank.store.energy=7000;w.record.budget={reserveFloor:50000};
  for(const role of ['miner','hauler'])w.h.addWorker(w.room,role).memory.role=role;
  const first=w.h.addWorker(w.room,'a'),extra=w.h.addWorker(w.room,'b');
  first.pos=w.at(11,11);extra.pos=w.at(12,10);
  w.h.load('economy.stations').forWorker=()=>null;
  const run=c=>w.h.load('economy.worker').run(c,w.colony(),w.memory.block,new Map());
  run(first);assert.equal(first.calls[0].target,receiver);
  run(extra);assert.ok(!extra.calls.some(c=>c.action==='withdraw'));
  w.controller.ticksToDowngrade=10;extra.calls=[];run(extra);assert.equal(extra.calls[0].target,receiver);
});

test('engineer staffing distinguishes funded industry sites from ordinary work at the protected balance',()=>{
 const w=world(),site={id:'site',structureType:'lab',pos:w.at(30,30),progress:0,progressTotal:5000};
 w.record.staffing.requiredWorkerWork=2;w.room.controller.level=6;w.bank.store.energy=105000;w.record.investment={remaining:10000};
 w.objects[w.h.constants.FIND_MY_CONSTRUCTION_SITES]=[site];
 const budget=()=>w.h.load('economy.budget').update(w.colony(),w.record);
 budget();assert.ok(w.record.budget.engineerWork>0,'funded lab builders');
 const e=w.engineer('builder');w.h.load('economy.engineer').run(e,w.colony(),w.memory.block,new Map());
 assert.equal(e.calls[0]?.action,'withdraw');
 // The last paid load still belongs to the lab after the withdrawal reaches the floor.
 w.bank.store.energy=100000;e.store.energy=50;e.calls=[];
 const rampart={...site,id:'gate',structureType:'rampart'};
 const gate=w.barrier('unfinished','rampart',100000);
 w.record.perimeter={version:2,tiles:[{x:gate.pos.x,y:gate.pos.y,type:'rampart'}]};
 w.objects[w.h.constants.FIND_MY_CONSTRUCTION_SITES].push(rampart);
 w.h.load('economy.engineer').run(e,w.colony(),w.memory.block,new Map());
 assert.equal(e.calls[0]?.target,site);
 w.objects[w.h.constants.FIND_MY_CONSTRUCTION_SITES].pop();w.bank.store.energy=105000;
 delete w.record.perimeter;site.structureType='road';delete w.record.investment;
 w.record.forwardReserve=5000;budget();assert.equal(w.record.budget.engineerWork,0);
});

test('two distributors share a one-energy priority refill and independently free storage',()=>{
 for(const free of [0,20]){
  const w=world();w.link('hub',24,23);w.link('receiver',11,10);
  w.spawn.store.energy=299;w.room.energyAvailable=1799;
  w.bank.store.energy=51300+free;w.record.budget={reserveFloor:50000};w.record.investment={remaining:1300};
  const jobs=new Map(),carriers=['first','second'].map(n=>w.h.addWorker(w.room,n));
  for(const c of carriers){c.memory.role='distributor';w.h.load('economy.hauler').run(c,w.colony(),w.memory.block,jobs);}
  assert.equal(carriers[0].calls.find(c=>c.action==='withdraw')?.amount,free+1);
  assert.equal(jobs.get('pickup:bank'),free+1);
 }
});

test('emergency and focused construction can still refill beyond the ordinary pledge limit',()=>{
 for(const mode of ['hostiles','downgrade','focused']){
  const w=world();w.room.energyAvailable=1799;w.spawn.store.energy=299;
  w.bank.store.energy=50000;w.record.budget={reserveFloor:50000};w.record.investment={remaining:2650};
  const carrier=w.h.addWorker(w.room,'runner');carrier.memory.role='distributor';
  const colony=w.colony();
  if(mode==='hostiles')colony.hostiles=[{id:'hostile'}];
  if(mode==='downgrade')colony.controller.ticksToDowngrade=5;
  if(mode==='focused'){
   const assignment=w.h.load('economy.construction').assignment;
   w.h.load('economy.construction').assignment=c=>({...assignment(c),focused:true});
  }
  w.h.load('economy.hauler').run(carrier,colony,w.memory.block,new Map());
  assert.equal(carrier.calls.find(c=>c.action==='withdraw')?.amount,50,mode);
 }
});

test('moving crew cost to the unpaid refill preserves the strategic recovery gap',()=>{
 const w=world();w.room.controller.level=6;w.bank.store.energy=252500;
 w.record.investment={remaining:2650};
 const budget=()=>w.h.load('economy.budget').update(w.colony(),w.record);
 budget();assert.equal(w.record.budget.reserveTarget,250000);
 const before=w.record.budget.recovery.reason;assert.notEqual(before,'TARGET_FUNDED');
 w.record.investment.remaining-=600;w.record.spawnRefill={bank:'bank',amount:600,pool:1200,tick:1};
 budget();assert.equal(w.record.budget.recovery.reason,before);
 delete w.record.spawnRefill;budget();assert.equal(w.record.budget.recovery.reason,'TARGET_FUNDED');
});

for(const claim of ['haul','forward','project','failed pickup'])test('priority withdrawal protects '+claim,()=>{
 const w=world();w.link('hub',24,23);w.link('receiver',11,10);w.spawn.store.energy=299;
 w.bank.store.energy=50900;w.record.budget={reserveFloor:50000};
 if(claim==='haul')w.record.industry={haul:{from:'bank',to:'term',resource:'energy',amount:900}};
 if(claim==='forward')w.record.forwardReserve=900;
 if(claim==='project')w.record.industryProject={type:'lab',cost:900};
 if(claim==='failed pickup')w.record.investment={remaining:900};
 const jobs=new Map(), tryPickup=(name,rc)=>{
  const c=w.h.addWorker(w.room,name);c.memory.role='distributor';c.actionResults.withdraw=rc;
  w.h.load('economy.hauler').run(c,w.colony(),w.memory.block,jobs);
  return c.calls.find(a=>a.action==='withdraw')?.amount;
 };
 if(claim==='failed pickup'){tryPickup('far',-9);assert.equal(jobs.get('pickup:bank')||0,0);}
 assert.equal(tryPickup('near',0),1);
});

test('a recovery engineer without project funding keeps its perimeter repair',()=>{
 const w=world(),gate=w.barrier('gate','rampart',100000),e=w.engineer('repairer',50);
 w.record.perimeter={version:2,tiles:[{type:'rampart',x:gate.pos.x,y:gate.pos.y}]};
 w.bank.store.energy=50000;w.record.budget={reserveFloor:50000,industryBacklog:5000,engineerWork:1};
 w.objects[w.h.constants.FIND_MY_CONSTRUCTION_SITES]=[{id:'lab',structureType:'lab',pos:w.at(32,30),progress:0,progressTotal:5000}];
 w.h.load('economy.engineer').run(e,w.colony(),w.memory.block,new Map());assert.equal(e.calls[0]?.target,gate);
});

for(const [name,headroom,reserved,rc,dedicated] of [
 ['mixed',60,0,0,true],['one pledged energy',99,0,0,true],
 ['earlier pickup',110,30,0,true],['entirely ordinary',100,0,0,false],
 ['rejected mixed pickup',60,0,-9,false]
])test('engineer load ownership across reset: '+name,()=>{
 const w=world(),engineer=w.engineer('builder'),gate=w.barrier('gate','rampart',100000);
 const site={id:'lab',structureType:'lab',pos:w.at(32,30),progress:4950,progressTotal:5000};
 w.record.perimeter={version:2,tiles:[{type:'rampart',x:gate.pos.x,y:gate.pos.y}]};
 w.record.budget={reserveFloor:50000,industryBacklog:50,engineerWork:1};
 w.objects[w.h.constants.FIND_MY_CONSTRUCTION_SITES]=[site];
 w.bank.store.energy=50000+headroom;engineer.actionResults.withdraw=rc;
 const run=jobs=>w.h.load('economy.engineer').run(engineer,w.colony(),w.h.Memory.enclave.block,jobs);
 const jobs=new Map([['pickup:bank',reserved]]);run(jobs);
 assert.equal(engineer.calls.find(c=>c.action==='withdraw')?.amount,50);
 assert.equal(!!engineer.memory.industryConstruction,dedicated);
 if(rc!==0){
  assert.equal(jobs.get('pickup:bank'),reserved);
  const peer=w.engineer('near');w.record.budget.engineerWork=2;
  w.h.load('economy.engineer').run(peer,w.colony(),w.memory.block,jobs);
  assert.equal(peer.calls[0].amount,50);assert.equal(peer.memory.industryConstruction,true);
  return;
 }
 // Other pickups and the engineer's load have now settled.
 w.bank.store.energy=50000;engineer.store.energy=50;w.h.reset();engineer.calls=[];
 run(new Map());
 assert.equal(engineer.calls[0].target,dedicated?site:gate);
 gate.hits=1;engineer.calls=[];run(new Map());assert.equal(engineer.calls[0].target,gate);
});
