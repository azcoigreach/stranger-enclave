'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {harness, position, store} = require('./harness');

function world() {
  const h=harness(), {room,spawn,objects}=h.addRoom('W5N1',{level:4});
  const sites=objects[h.constants.FIND_MY_CONSTRUCTION_SITES]=[];
  const structures=objects[h.constants.FIND_STRUCTURES];
  const drops=objects[h.constants.FIND_DROPPED_RESOURCES]=[];
  const first=h.addWorker(room,'a',50), c=h.addWorker(room,'b',50);
  const site=(id,x,structureType='extension')=>({id,structureType,pos:position(x,25),progress:0});
  Object.assign(c.actionResults,{build:-9,transfer:-9,repair:-9,pickup:-9,withdraw:-9});
  h.Game.getObjectById=id=>[...sites,...structures,...drops].find(s=>s.id===id)||null;
  const memory=h.load('core.memory').initialize();
  memory.colonies[room.name]={level:4,reason:'TEST'};
  function step(actor=c,deliveries=new Map()){
    h.reset();
    h.Game.time++;
    actor.calls=[];
    const m=h.Memory.enclave, tasks=h.load('core.assignments');
    const work={assignments:tasks.create(m)};
    h.load('economy.worker').run(actor,h.load('colony.snapshot').create(room),m.block,deliveries,work);
    work.assignments.finish();
    return tasks.report(actor.name);
  }
  return {h,room,spawn,sites,structures,drops,first,c,site,step};
}

test('a traveling builder holds a peer site across resets and yields to a tower, removal and starvation',()=>{
  const {sites,site,c,first,step}=world();
  sites.push(site('current',10));
  assert.equal(step().job?.target,'current');
  sites.push(site('near',30));
  c.pos=position(23,25);
  assert.equal(step().job.target,'current');
  sites.push(site('tower',40,'tower'));
  assert.equal(step().job.target,'tower');
  sites.pop();
  assert.equal(step().job.target,'near');
  step(first);
  assert.equal(first.memory.task,'UPGRADE');
  c.store.energy=0;
  assert.equal(step().active,0);
  assert.equal(c.memory.task,'HARVEST');
});

test('a refill trip keeps its destination, respects incoming supply and responds to no path',()=>{
  const {structures,c,site,step}=world();
  const extension=(id,x)=>({...site(id,x),my:true,store:store(0)});
  structures.push(extension('one',9));
  assert.equal(step().job?.target,'one');
  structures.push(extension('two',30));
  c.pos=position(23,25);
  assert.equal(step().job.target,'one');
  c.pos=position(22,25);
  assert.equal(step(c,new Map([['one',50]])).job.target,'two');
  c.pos=position(25,25);
  c.moveTo=()=>-2;
  const result=step();
  assert.equal(result.active,0);
  assert.equal(result.reasons.BLOCKED,1);
  c.moveTo=()=>0;
  assert.equal(step().job.target,'one');
});

test('salvage retains a live pile but releases it on depletion and downgrade',()=>{
  const {drops,site,c,room,step}=world();
  c.store.energy=0;
  const pile=(id,x)=>({...site(id,x),resourceType:'energy',amount:50});
  drops.push(pile('first',9));
  assert.equal(step().job?.target,'first');
  drops.push(pile('other',30));
  assert.equal(step().job.target,'first');
  drops[0].amount=0;
  assert.equal(step().job.target,'other');
  c.store.energy=50;
  room.controller.ticksToDowngrade=50;
  assert.equal(step().active,0);
  assert.equal(c.memory.task,'PREVENT_DOWNGRADE');
});

test('engineer retains equal-priority sites and switches to a fragile rampart before construction',()=>{
  const {h,room,structures,sites,c,site,step}=world();
  c.memory.role='engineer';
  room.storage={...site('bank',15,'storage'),my:true,store:store(220000,1000000)};
  structures.push(room.storage);
  sites.push(site('b',9));
  h.load('economy.budget').update(h.load('colony.snapshot').create(room),h.Memory.enclave.colonies[room.name]);
  assert.equal(step().job?.target,'b');
  sites.push(site('a',32));
  assert.equal(step().job.target,'b');
  structures.push({...site('gate',40,'rampart'),my:true,hits:1,hitsMax:1000000});
  assert.equal(step().job.target,'gate');
  assert.equal(c.memory.task,'ENGINEER_SAVE_RAMPART');
  c.store.energy=0;
  assert.equal(step().job.target,'bank');
});

test('two builders can approach the same tower without reserving its energy',()=>{
  const {h,sites,c,room,step}=world();
  sites.push({id:'tower',structureType:'tower',pos:position(10,25)});
  const other=h.addWorker(room,'d',50);
  other.actionResults.build=-9;
  const tasks=h.load('core.assignments'), work={assignments:tasks.create(h.Memory.enclave)};
  const colony=h.load('colony.snapshot').create(room), deliveries=new Map();
  for (const actor of [c,other]) {
    h.load('economy.worker').run(actor,colony,h.Memory.enclave.block,deliveries,work);
    assert.equal(tasks.report(actor.name).job.target,'tower');
  }
  assert.equal(tasks.report().active,2);
  assert.equal(tasks.report().reserved,0);
  c.pos=position(12,25);
  c.actionResults.build=0;
  assert.equal(step().reasons.COMPLETE,1);
});

test('a stalled refill releases its trip and tries an alternate for the expiry tick',()=>{
  const {h,structures,c,site,step}=world();
  structures.push(...[site('near',30),site('far',12)].map(s=>({...s,my:true,store:store(0)})));
  const job=step().job;
  assert.equal(job.target,'near');
  h.Game.time=job.expires-1;
  const result=step();
  assert.equal(result.job.target,'far');
  assert.equal(result.reasons.TIMEOUT,1);
  assert.equal(c.calls.filter(a=>a.action==='transfer').length,1);
});
