'use strict';
const territory=require('territory.policy');
const config=require('core.config');

/** Room geography survives occupation and changes to the controller.
 * @param {Room} room @param {BlockBounds} block @param {boolean} lairs */
function base(room,block,lairs){
  if(room.controller)return 'controller';
  if(territory.highway(room.name,block))return 'highway';
  const pos=territory.coordinates(room.name);
  const offset=Math.max(Math.abs(pos.x-block.minX-4),Math.abs(pos.y-block.minY-4));
  return offset===0?'center':offset===1||lairs?'keeper':'controllerless';
}
/** One local entry and interior retreat candidate per side. These are
 * observations, never permission to send a crew across the next room.
 * @param {Room} room @param {Set<number>} blocked */
function crossings(room,blocked){
  const terrain=room.getTerrain(),exits=Game.map.describeExits(room.name)||{};
  const result=[];
  for(const [side,to] of Object.entries(exits)){
    for(let i=0;i<48;i++){
      const p=i%2?25-(i+1)/2:25+i/2;
      const entry=side==='1'?{x:p,y:0}:side==='3'?{x:49,y:p}:side==='5'?{x:p,y:49}:{x:0,y:p};
      const retreat={x:Math.min(48,Math.max(1,entry.x)),y:Math.min(48,Math.max(1,entry.y))};
      if([entry,retreat].some(t=>blocked.has(t.y*50+t.x)||(terrain.get(t.x,t.y)&TERRAIN_MASK_WALL)))continue;
      result.push({to,entry,retreat});break;
    }
  }
  return result;
}
/** @param {Room} room @param {IntelRecord} info @param {IntelRecord|undefined} previous
 * @param {BlockBounds} block @param {AnyStructure[]} structures @param {Ruin[]} ruins @param {Set<number>} blocked */
function observe(room,info,previous,block,structures,ruins,blocked){
  const invaders=info.hostiles?.some(p=>p.kind==='invader')||false;
  const keeper=info.hostiles?.some(p=>p.kind==='keeper')||false;
  const old=previous?.npcState;
  const ruin=ruins.find(r=>r.structure?.structureType===STRUCTURE_INVADER_CORE);
  // No extra per-structure pass for ordinary colonies or neutral mines.
  if(room.controller&&!info.npc&&!invaders&&!keeper&&!ruin&&!old)return;
  const core=info.npc?structures.find(s=>s.structureType===STRUCTURE_INVADER_CORE):undefined;
  const lairs=info.npc&&structures.some(s=>s.structureType===STRUCTURE_KEEPER_LAIR);
  const kind=base(room,block,!!lairs||old?.base==='keeper');
  const roaming=invaders&&(!core||core.level===0);
  const phase=core?core.level===0?'lesser':core.ticksToDeploy>0?'deploying':'active':
    ruin?'ruins':roaming?'roaming':keeper||lairs?'guarded':'clear';
  /** @type {NpcState} */
  const state={base:kind,phase,roaming,towers:[],containers:[],ramparts:[],crossings:[]};
  info.npcState=state;
  if(!core&&old)state.coreClearedAt=old.core?Game.time:old.coreClearedAt;
  if(phase==='clear'){
    state.clearedAt=old?.phase==='clear'?old.clearedAt:Game.time;
    return;
  }
  if(ruin)state.ruin={id:ruin.id,x:ruin.pos.x,y:ruin.pos.y,decayAt:Game.time+ruin.ticksToDecay};
  if(core){
    const effect=core.effects?.find(e=>typeof EFFECT_COLLAPSE_TIMER!=='undefined'&&e.effect===EFFECT_COLLAPSE_TIMER);
    state.core={id:core.id,level:core.level,x:core.pos.x,y:core.pos.y,
      deployAt:core.ticksToDeploy>0?Game.time+core.ticksToDeploy:undefined,
      collapseAt:effect?Game.time+effect.ticksRemaining:undefined};
  }

  for(const s of structures){
    const t=s.structureType;
    if('my' in s&&s.my)continue;
    if(t!==STRUCTURE_TOWER&&t!==STRUCTURE_CONTAINER&&t!==STRUCTURE_RAMPART)continue;
    if((s.structureType===STRUCTURE_TOWER||s.structureType===STRUCTURE_CONTAINER)&&!s.store){
      state.truncated=true;continue;
    }
    const list=t===STRUCTURE_TOWER?state.towers:t===STRUCTURE_RAMPART?state.ramparts:state.containers;
    if(list.length>=config.npcStructures){state.truncated=true;continue;}
    const point={id:s.id,x:s.pos.x,y:s.pos.y};
    if(s.structureType===STRUCTURE_TOWER)state.towers.push({...point,energy:s.store.energy,active:s.isActive?.()!==false});
    if(s.structureType===STRUCTURE_CONTAINER)state.containers.push({...point,used:s.store.getUsedCapacity()||0});
    if(s.structureType===STRUCTURE_RAMPART)state.ramparts.push({...point,hits:s.hits});
  }
  state.crossings=crossings(room,blocked);
}
/** Derive age at read time. Project existing defender profiles and resource
 * access data without duplicating positions, boosts or body data in Memory.
 * @param {IntelRecord} info */
function read(info){
  const n=info.npcState;
  if(!n)return;
  const age=Game.time-info.lastSeen;
  return {...n,age,uncertain:age!==0||!!n.truncated||!!n.core&&!Number.isFinite(n.core.level),
    keepers:info.hostiles?.filter(p=>p.kind==='keeper')||[],
    invaders:info.hostiles?.filter(p=>p.kind==='invader')||[],
    lairs:info.outpost?.lairs||[],sites:info.outpost?.sites||[]};
}
module.exports={read,observe};
