'use strict';
// Run the installed controller processor in memory. No game server or database.
// Income histories, local refills, and the other expenses are fixture inputs.
const assert=require('node:assert/strict');
const path=require('node:path');
const {world}=require('../tests/fixtures/surplus-upgrading');
const engine=path.resolve(process.argv[2]);
process.env.ENCLAVE_ENGINE_ROOT=engine;
process.env.DRIVER_MODULE=require.resolve('./defense-engine-driver.cjs');
const upgrade=require(path.join(engine,'src/processor/intents/creeps/upgradeController'));
const C=require('./defense-engine-driver.cjs').constants;
const ticks=300;

function run(level,mode){
  const w=world(level),{h,room}=w;
  const income=mode==='remote'?{remote:9}:mode==='imports'?{incoming:8}:{};
  w.window(income);h.reset();w.window(income);
  const order=w.request();
  if(order){
    assert.equal(order.reason,'CONTROLLER_WORK_DEFICIT');
    w.worker(5,order.body.length/3);
  }
  const colony=w.snapshot(),workers=colony.workers.filter(c=>c.memory.role==='bootstrap');
  const controller={_id:'controller',type:'controller',level,progress:0,x:10,y:10,user:'test'};
  const scope={roomObjects:{controller},bulk:{update(){}},stats:{inc(){}},bulkUsers:{},eventLog:[],gameTime:h.Game.time};
  const parts=workers.reduce((n,c)=>n+c.getActiveBodyparts('work'),0);
  const start=room.storage.store.energy;
  // Each alternative pays the whole additional body up front. Common running
  // costs are the same across cases. Remote receipts are net of crew upkeep.
  room.storage.store.energy-=(order?.body.length||0)/3*200;
  let idle=0,spent=0;
  for(const c of workers){
    const station=h.load('economy.stations').forWorker(c,colony);
    assert.ok(station && station.inRangeTo(room.controller,3));
    c.pos=station;
    c.upgradeController=target=>{
      assert.equal(target,room.controller);
      upgrade({_id:c.id,type:'creep',user:'test',body:c.body,store:c.store,x:c.pos.x,y:c.pos.y,actionLog:{}},
        {id:controller._id},scope);
      return 0;
    };
  }
  for(let tick=0;tick<ticks;tick++){
    scope.gameTime=++h.Game.time;
    controller._upgraded=0;scope.eventLog=[];
    room.storage.store.energy+=20-4+(mode==='local'?0:8);
    const deliveries=new Map();
    let capacity=20;
    for(const c of workers){
      // The same 20 energy/tick delivery capacity applies in all nine runs.
      const refill=Math.min(c.getActiveBodyparts('work'),room.storage.store.energy,capacity);
      capacity-=refill;
      room.storage.store.energy-=refill;c.store.energy+=refill;
      h.load('economy.worker').run(c,colony,h.Memory.enclave.block,deliveries);
    }
    const used=scope.eventLog.reduce((n,e)=>n+e.data.energySpent,0);
    assert.ok(used<=parts && (level!==8 || used<=C.CONTROLLER_MAX_UPGRADE_PER_TICK));
    spent+=used;idle+=parts-used;
  }
  if(level<8)assert.equal(controller.progress,spent);
  return {level,mode,parts,progress:controller.progress,spent,idleWorkTicks:idle,storageDelta:room.storage.store.energy-start};
}

for(const level of [6,7,8]){
  const [local,remote,imports]=['local','remote','imports'].map(mode=>run(level,mode));
  for(const high of [remote,imports]){
    if(level<8)assert.ok(high.progress>local.progress);
    else assert.equal(high.spent,15*ticks);
    assert.ok(high.storageDelta>local.storageDelta && high.storageDelta>=0);
    assert.equal(high.idleWorkTicks,0);
  }
  console.log(JSON.stringify([local,remote,imports]));
}
