'use strict';
// Matched dispatch replay. Use the selected checkout's own modules and harness.
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const {harness,position,store}=require(path.join(root,'tests/harness'));

function replay(reverse){
  const h=harness(),{room,objects,spawn}=h.addRoom('W5N1',{level:4});
  h.load('core.memory').initialize();
  const bank=room.storage={my:true,id:'bank',structureType:'storage',pos:position(15,25),store:store(5000,10000)};
  const structures=objects[h.constants.FIND_STRUCTURES];
  structures.push(bank);
  const source=objects[h.constants.FIND_SOURCES][0];
  source.pos=position(19,25);
  const carriers=['left','right'].map((name,i)=>{
    const c=h.addWorker(room,name,i?0:50);
    c.memory.role='hauler';c.memory.sourceId=source.id;
    c.pos=position(19,24+2*i);
    return c;
  });
  if(reverse)carriers.reverse();
  const useful={left:0,right:0},last=new Map();
  let emptySteps=0,changes=0,withdrawn=0;
  for(let tick=1;tick<=120;tick++){
    h.Game.time=tick;
    if(tick===4||tick===63)h.reset();else h.persistMemory();
    if(tick%20===1)spawn.store.energy=Math.max(0,spawn.store.energy-50);
    room.energyAvailable=spawn.store.energy;
    const snapshot=h.load('colony.snapshot');
    snapshot.begin();
    const colony=snapshot.create(room),mem=h.Memory.enclave;
    const work={assignments:h.load('core.assignments').create(mem)},issued=new Map(),effects=[];
    // Parallel lanes, one plain step per turn. Store changes resolve together.
    h.load('movement.local').move=(c,p)=>{
      const dx=Math.sign(p.x-c.pos.x);
      if(dx)effects.push(()=>{
        if(!c.store.energy)emptySteps++;
        c.pos=position(c.pos.x+dx,c.pos.y);
      });
      return 0;
    };
    for(const c of carriers){
      if(tick===1&&c.name==='right')continue;
      for(const action of ['transfer','withdraw'])c[action]=(target,resource,amount)=>{
        const id=target.id;
        if(last.has(c.name)&&last.get(c.name)!==id)changes++;
        last.set(c.name,id);
        if(!c.pos.inRangeTo(target,1))return -9;
        effects.push(()=>{
          const [from,to]=action==='transfer'?[c,target]:[target,c];
          assert.ok(amount>0&&from.store.energy>=amount&&to.store.getFreeCapacity()>=amount);
          from.store.energy-=amount;to.store.energy+=amount;
          if(to===spawn)useful[c.name]+=amount;
          if(from===bank)withdrawn+=amount;
          last.delete(c.name);
        });
        return 0;
      };
      h.load('economy.hauler').run(c,colony,mem.block,issued,work);
      work.assignments.end(c.name,'PREEMPTED');
    }
    work.assignments.finish();
    for(const apply of effects)apply();
  }
  return {useful,emptySteps,changes,withdrawn,spawnEnergy:spawn.store.energy};
}

function dispatch(emptyFirst){
  const h=harness(),{room,objects}=h.addRoom('W5N1',{level:6});
  const mem=h.load('core.memory').initialize(),snap=h.load('colony.snapshot');
  const hauler=h.load('economy.hauler');
  const structures=objects[h.constants.FIND_STRUCTURES];
  let reads=0;
  for(let i=0;i<40;i++){
    const box=store((emptyFirst?i<10:i>=30)?0:50);
    const free=box.getFreeCapacity;
    box.getFreeCapacity=()=>{reads++;return free.call(box)};
    structures.push({my:true,id:'e'+i,structureType:'extension',store:box,pos:position(10+i%10,10+Math.floor(i/10))});
  }
  for(let i=0;i<6;i++)h.addWorker(room,'worker'+i,i*4);
  const crew=Array.from({length:6},(_,i)=>{
    const c=h.addWorker(room,'carrier'+i,50);
    c.memory.role='hauler';
    c.memory.sourceId=objects[h.constants.FIND_SOURCES][0].id;
    c.actionResults.transfer=-9;
    return c;
  });
  h.load('movement.local').move=()=>0;
  function run(){
    h.Game.time++;snap.begin();
    const colony=snap.create(room),work={assignments:h.load('core.assignments').create(mem)},map=new Map();
    for(const c of crew){
      c.calls=[];
      hauler.deliver(c,colony,mem.block,map,false,work);
      work.assignments.end(c.name,'PREEMPTED');
    }
    work.assignments.finish();
    assert.equal(map.size,6);
  }
  for(let i=0;i<100;i++)run();
  reads=0;
  const start=process.cpuUsage();
  for(let i=0;i<1500;i++)run();
  const cpu=process.cpuUsage(start);
  return {extensionReads:reads,hostCpuMs:(cpu.user+cpu.system)/1000};
}
console.log(JSON.stringify({forward:replay(false),reverse:replay(true),emptyFirst:dispatch(true),fullFirst:dispatch(false)}));
