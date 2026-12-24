'use strict';
// Controlled inputs for isolated accounting boundaries. Resources and successful
// intents are native engine values. The long regional and mine fixtures run main.
let generation;
module.exports.loop=function(){
  const m=require('core.memory').initialize(), room=Game.rooms.W7N6, bank=room.storage;
  if(!generation)generation=Memory.generations=(Memory.generations||0)+1;
  const c=require('colony.snapshot').create(room), stock=require('industry.stock');
  const f=require('economy.funding'), inv=require('economy.investment');
  const r=m.colonies[room.name] ||= {budget:{reserveFloor:100000},investment:{remaining:2650}};
  const result=Memory.results ||= {}, spawn=c.spawns[0];
  if(Game.time===1){
    r.forwardReserve=1200;r.growth={extra:2000};
    result.forward=bank.store.energy-require('economy.growth').target(r,bank.store.energy);
    delete r.forwardReserve;delete r.growth;
    r.budget.reserveFloor=bank.store.energy;
    const jobs=new Map();
    for(const name of ['dist','second'])require('economy.hauler').run(Game.creeps[name],c,m.block,jobs);
    result.reserved=jobs.get('pickup:'+bank.id);
    result.site=room.createConstructionSite(43,27,STRUCTURE_LAB);
  }
  if(Game.time===2){
    result.withdrawn=103200-bank.store.energy;
    r.investment.remaining=10000;r.staffing={requiredWorkerWork:2};
    require('economy.budget').update(c,r);
    result.engineer=r.budget.engineerWork;
    require('economy.engineer').run(Game.creeps.engineer,c,m.block,new Map());
    r.industryProject={type:'extractor',cost:5000,requiredStorage:105000};
    // A full site queue prevents any placement on this pass.
    require('planning.bootstrap').run({...c,sites:[c.sites[0],c.sites[0],c.sites[0]]},r,()=>false);
    result.deferred=r.industryProject?.cost || 0;
    delete r.industryProject;
    r.budget.industryBacklog=0; // End the independent planner case.
    r.industry={haul:{from:bank.id,to:room.terminal.id,resource:RESOURCE_ENERGY,amount:900}};
    require('industry.local').run(c,r,m,new Set());
    require('industry.local').haul(c,r,m,new Set(),new Map());
  }
  if(Game.time===3){
    require('economy.engineer').run(Game.creeps.engineer,c,m.block,new Map());
    result.courier=Game.creeps.courier.store.energy;
    delete r.industry;
    const target=Game.rooms.W6N6?.find(FIND_SOURCES)[0]?.id || 'remote-source';
    const op={sourceId:target,room:'W6N6',spawnEnergy:0,delivered:0};
    r.expansion={remote:op,remotes:[op]};
    r.budget.reserveFloor=100000;r.investment={sourceId:target,room:op.room,remaining:2650,reservation:1300};
    const prod=require('economy.production'), prior=prod.request;
    prod.request=()=>({role:'remoteHauler',sourceId:target,targetRoom:op.room,priority:1,reason:'FIXTURE',body:Array(6).fill([CARRY,MOVE]).flat()});
    result.before=stock.spendable(r,room);
    try{require('economy.spawn').run(c,m,r);}finally{prod.request=prior;}
    result.after=stock.spendable(r,room);result.purchase=op.spawnEnergy;
  }
  if(Game.time>=4){
    if(inv.reconcileRefill)inv.reconcileRefill(r,room);
    if(Game.time===4){result.built=c.sites[0]?.progress || 0;result.nativeBirth=spawn.spawning?.name;result.pool=room.energyAvailable;}
    if(Game.time===6)result.delayFree=stock.spendable(r,room);
    if(Game.time===7)result.transfer=Game.creeps.direct.transfer(spawn,RESOURCE_ENERGY);
    if(Game.time===8){
      result.refilled=room.energyAvailable-result.pool;result.afterRefill=stock.spendable(r,room);
      result.remaining=r.investment.remaining;
    }
  }
  if(Game.time===9)result.destruction=bank.destroy();
  if(Game.time>=10 && !bank){
    inv.reconcile(c,r,m);
    result.lost=!r.investment && !r.spawnRefill && !r.replacementReserve;
  }
  if(result.lost && bank)result.recovered=stock.spendable(r,room);
  console.log('OBS '+JSON.stringify({t:Game.time,generation,result,bucket:Game.cpu.bucket}));
};
