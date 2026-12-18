'use strict';
let generation;
module.exports.loop = function(){
  const memory = require('core.memory').initialize(), variant='SCENARIO_VARIANT';
  const name='W7N6', room=Game.rooms[name];
  if(!Memory.industrySeeded){
    Memory.industrySeeded=true;
    const record=memory.colonies[name] ||= {};
    record.links={hub:{x:44,y:26},controller:{x:39,y:23},status:'BUILT'};
    const positions=[['extractor',32,23],['terminal',34,22],['lab',35,22],['lab',36,23],['lab',35,24]];
    if(variant==='progression'){
      positions.splice(2);
      for(const [dx,dy] of [[1,1],[2,2],[0,0],[2,0],[0,2],[3,1],[1,3],[3,3],[0,1],[3,2]])
        positions.push(['lab',26+dx,18+dy]);
      positions.push(['factory',31,19],['observer',32,19],['powerSpawn',33,19]);
    }
    const buildings=positions.map(([type,x,y])=>({type,x,y}));
    record.mature={version:2,status:'RESERVED',buildings,policyKey:require('planning.mature').policyKey(),
      labInputs:buildings.filter(b=>b.type==='lab').slice(0,2).map(({x,y})=>({x,y}))};
    record.perimeter={version:2,status:'ENCLOSED',tiles:[],inside:buildings.map(b=>b.y*50+b.x)};
    require('industry.stock').initialize(record).targets=variant==='batch' ? {UH2O:1000,O:0} : {UH2O:20,O:20};
    if(Game.creeps.supplier) Game.creeps.supplier.memory.home='W6N6';
  }
  if(!generation)generation=Memory.generations=(Memory.generations||0)+1;
  require('bot').loop();
  const state=memory.colonies[name].industry || {}, supplier=memory.colonies.W6N6?.industry || {};
  const structures=room.find(FIND_STRUCTURES);
  console.log('OBS '+JSON.stringify({t:Game.time,variant,generation,level:room.controller.level,planning:memory.colonies[name].planning,project:memory.colonies[name].industryProject,
    buildings:structures.map(s=>s.structureType).filter(t=>['lab','terminal','extractor',...(variant==='progression'?['factory','observer','powerSpawn']:[])].includes(t)),
    sites:room.find(FIND_MY_CONSTRUCTION_SITES).map(s=>({id:s.id,type:s.structureType,total:s.progressTotal,left:s.progressTotal-s.progress})),
    mineral:room.find(FIND_MINERALS)[0].mineralAmount,storage:room.storage.store,
    carriedO:Game.creeps['oxygen-miner']?.store.O,
    reaction:state.reaction,batch:state.batch,delivered:state.delivered,mining:state.mining,
    labs:structures.filter(l=>l.structureType==='lab').map(l=>l.store),
    feeFunding:variant==='fees' ? {terminal:Game.rooms.W6N6.terminal.store.energy,storage:Game.rooms.W6N6.storage.store.energy,
      floor:memory.colonies.W6N6.budget?.reserveFloor,haul:supplier.haul} : undefined,
    supplier:supplier.terminal,shipment:supplier.shipment,receipts:supplier.receipts,alerts:memory.alerts}));
};
