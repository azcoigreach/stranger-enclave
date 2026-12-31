'use strict';
const {harness,store,position}=require('../harness');

function world(level=6){
  const h=harness(),{room,objects,controller}=h.addRoom('W5N1',{level});
  room.energyAvailable=room.energyCapacityAvailable=1800;
  controller.ticksToDowngrade=100000;
  room.storage={my:true,id:'bank',isActive:()=>true,pos:position(24,23),store:store(600000,1000000)};
  const name=room.name;
  h.load('core.memory').initialize().colonies[name]={budget:{reserveFloor:100000,reserveRecovery:0,
    spending:0,measuredSpawnLoad:0},growth:{extra:2000}};
  const record=()=>h.Memory.enclave.colonies[name];
  const body=(role,id,parts,sourceId)=>{
    const c=h.addWorker(room,id);
    Object.assign(c.memory,{role,sourceId});
    c.body=parts.map(type=>({type,hits:100}));
    c.store=store(0,c.getActiveBodyparts('carry')*50);
    return c;
  };
  for(const source of objects[h.constants.FIND_SOURCES]){
    body('miner','m'+source.id,[...Array(5).fill('work'),'move'],source.id);
    body('hauler','h'+source.id,Array(2).fill(['carry','move']).flat(),source.id);
  }
  body('distributor','d',['carry','move']);
  const worker=(n,units)=>body('bootstrap','w'+n,Array(units).fill(['work','carry','move']).flat());
  for(let i=0;i<5;i++)worker(i,3);
  const snapshot=()=>h.load('colony.snapshot').create(room);
  const plan=()=>h.load('economy.demand').plan(snapshot(),record());
  const request=()=>h.load('economy.production').request(snapshot(),plan());
  let to=0;
  function window({remote=0,incoming=0,spent=15,expenses={},delta=20000}={}){
    to+=1500;
    const version=h.load('version');
    const flows={localHarvest:30000,spawnEnergy:4800+(remote?1500:0),towerEnergy:0,linkLoss:0,
      terminalIn:incoming*1500,groundIn:0,terminalOut:0,groundOut:0,externalOut:0,sold:0,marketFees:0,
      transferFees:0,buildEnergy:0,repairEnergy:0,upgradeEnergy:spent*1500,...expenses};
    const routes=remote?{mine:{room:'W5N2',delivered:remote*1500,crewEnergy:1200,reservationEnergy:300}}:{};
    const row={ticks:1500,level,lastSeen:to,flows,routes,storageDelta:delta,storageIntervals:1500};
    h.Game.time=to+2;
    h.Memory.enclave.observation={previous:{version,from:to-1499,to,ticks:1500,rooms:{[name]:row}},
      current:{version,from:to+1,to:to+1,ticks:1,rooms:{}}};
    return plan().workerWork;
  }
  return {h,room,objects,controller,record,snapshot,plan,request,window,worker};
}

module.exports={world};
