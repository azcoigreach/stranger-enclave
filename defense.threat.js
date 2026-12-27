'use strict';

/** Only active parts contribute now. Keep damage ratios and self-heal by
 * body position even for broken parts that a subsequent heal can restore.
 * @param {Creep} creep @returns {CombatProfile} */
function profile(creep) {
  /** @type {Record<string,number>} */ const parts={};
  /** @type {Record<string,number>} */ const boosts={};
  let attack=0,ranged=0,heal=0,dismantle=0,move=0,effectiveHits=0,reduction=1,weight=0;
  /** @type {number[] | undefined} */ let armor;
  /** @type {number[] | undefined} */ let healAt;
  for(let i=0;i<creep.body.length;i++){
    const part=creep.body[i];
    const effects=part.boost ? /** @type {Record<string,number>} */ ((/** @type {Record<string,Record<string,Record<string,number>>>} */ (BOOSTS))[part.type]?.[part.boost]||{}) : {};
    if(effects.damage)(armor||=Array(creep.body.length).fill(1))[i]=effects.damage;
    if(part.type===HEAL)(healAt||=Array(creep.body.length).fill(0))[i]=HEAL_POWER*(effects.heal||1);
    if(part.hits<=0)continue;
    parts[part.type]=(parts[part.type]||0)+1;
    if(part.boost)boosts[part.boost]=(boosts[part.boost]||0)+1;
    if(part.type===ATTACK)attack+=ATTACK_POWER*(effects.attack||1);
    if(part.type===RANGED_ATTACK)ranged+=RANGED_ATTACK_POWER*(effects.rangedAttack||1);
    if(part.type===HEAL)heal+=HEAL_POWER*(effects.heal||1);
    if(part.type===WORK)dismantle+=DISMANTLE_POWER*(effects.dismantle||1);
    if(part.type===MOVE)move+=2*(effects.fatigue||1);else weight++;
    const damage=effects.damage||1;reduction=Math.min(reduction,damage);effectiveHits+=part.hits/damage;
  }
  if(healAt)for(let i=healAt.length-2;i>=0;i--)healAt[i]+=healAt[i+1];
  // A snapshot can have gaps. Until the processor rebuilds the body, total
  // hits alone cannot tell us which parts absorb the next attack.
  const observedHits=armor&&creep.body.some((part,i)=>i>0&&part.hits<100&&creep.body[i-1].hits>0)
    ?creep.body.map(part=>part.hits):undefined;
  const owner=creep.owner?.username||'';
  return {id:creep.id,owner,kind:owner==='Invader'?'invader':owner==='Source Keeper'?'keeper':'player',
    x:creep.pos.x,y:creep.pos.y,parts,boosts,attack,ranged,heal,dismantle,move,weight,reduction,effectiveHits,armor,healAt,observedHits,
    maxHits:creep.hitsMax??creep.body.length*100,hits:creep.hits??creep.body.reduce((n,p)=>n+p.hits,0),ttl:creep.ticksToLive??CREEP_LIFE_TIME,fatigue:creep.fatigue||0};
}
/** @param {Creep} creep */
function armed(creep) {
  return creep.body.some(p => p.hits > 0 && (p.type === ATTACK || p.type === RANGED_ATTACK));
}
/** @param {CombatProfile | undefined} profile */
function armedProfile(profile) { return Boolean(profile && (profile.attack > 0 || profile.ranged > 0)); }
/** @param {CombatProfile[]} profiles */
function strength(profiles){
  const sum=(/** @type {keyof CombatProfile} */ key)=>profiles.reduce((s,p)=>s+Number(p[key]),0);
  return {damage:sum('attack')+sum('ranged'),heal:sum('heal')/Math.min(1,...profiles.map(p=>p.reduction)),
    hits:sum('effectiveHits'),ranged:sum('ranged'),ttl:Math.max(0,...profiles.map(p=>p.ttl))};
}
/** Follow the current owned-room focus. Remote escorts retain healer-first order.
 * @param {Creep[]} hostiles @param {Room} [room] */
function targets(hostiles,room){
  if(hostiles.length<2)return hostiles.slice();
  const state=Memory.enclave?.defense;
  const focus=room&&state?.tick===Game.time&&state.rooms[room.name]?.focus;
  if(focus&&hostiles.some(h=>h.id===focus.id))return hostiles.slice().sort((a,b)=>
    Number(b.id===focus.id)-Number(a.id===focus.id));
  const assets=room?.find(FIND_STRUCTURES).filter(s=>
    s.structureType===STRUCTURE_TERMINAL && s.my || String(s.structureType)==='terminalNode') || [];
  const ranked=hostiles.map(creep=>{
    const stats=profile(creep);
    const threatens=assets.some(s=>{
      const range=creep.pos.getRangeTo(s);
      return (stats.ranged>0 && range<=3) || (range<=1 && (stats.attack>0 ||
        (stats.dismantle>0 && s.structureType===STRUCTURE_TERMINAL)));
    });
    return {creep,heal:stats.heal,threatens};
  });
  return ranked.sort((a,b)=>b.heal-a.heal || Number(b.threatens)-Number(a.threatens) ||
    a.creep.hits-b.creep.hits || a.creep.id.localeCompare(b.creep.id)).map(r=>r.creep);
}
/** Survival margin accounts for closing distance, damage and attrition. Ranged
 * bodies self-heal; melee bodies deliberately do not combine attack with heal.
 * @param {CombatProfile} own @param {CombatProfile[]} profiles @param {number} travel */
function holds(own,profiles,travel){
  const foe=strength(profiles),damage=own.ranged||own.attack;
  if(own.move<own.weight*2 || damage<=foe.heal || own.hits<own.maxHits*0.8)return false;
  const fight=Math.ceil(foe.hits/(damage-foe.heal))+10;
  return own.ttl>travel+fight+25 && own.effectiveHits*0.65>Math.max(0,foe.damage*(own.ranged?1:2)-own.heal)*(fight+3);
}
/** A disarmed fighter must still retreat even if it retains HEAL.
 * @param {Creep} c */
function medic(c){
  return c.getActiveBodyparts(HEAL)>0&&!c.body.some(part=>part.type===ATTACK||part.type===RANGED_ATTACK);
}
/** Recover until fully healed once close-range damage overwhelms self-healing.
 * Only the current room's observed weapons can put a fighter under fire.
 * @param {Creep} creep @param {CombatProfile} own @param {CombatProfile[]} local */
function needsRecovery(creep,own,local){
  if(creep.hits>=creep.hitsMax)return false;
  if(!armedProfile(own)||creep.hits<creep.hitsMax*0.8)return true;
  if(!own.heal)return false;
  if(creep.memory.task==='DEFENSE_RECOVER'||own.move<own.weight*2)return true;
  let incoming=0;
  for(const enemy of local){
    const range=creep.pos.getRangeTo(enemy.x,enemy.y);
    if(range<=1)incoming+=enemy.attack;
    if(range<=3)incoming+=enemy.ranged;
  }
  return incoming>0 && incoming>=own.heal;
}
/** Smallest affordable complete fighter, with one MOVE per other part. Ranged
 * healing is preferred for ranged enemies; pure melee is never sent after them.
 * @param {number} energy @param {CombatProfile[]} profiles @param {number} travel
 * @returns {BodyPartConstant[] | null} */
function bodyFor(energy,profiles,travel){
  /** @type {BodyPartConstant[][]} */ const choices=[];
  const foe=strength(profiles);
  const melee=BODYPART_COST[MOVE]+BODYPART_COST[ATTACK];
  const ranged=BODYPART_COST[MOVE]+BODYPART_COST[RANGED_ATTACK];
  const medic=BODYPART_COST[MOVE]+BODYPART_COST[HEAL];
  if(!foe.ranged)for(let n=1;n<=25 && n*melee<=energy;n++)choices.push([...Array(n).fill(MOVE),...Array(n).fill(ATTACK)]);
  for(let r=1;r<=20 && r*ranged+medic<=energy;r++)if(r*RANGED_ATTACK_POWER>foe.heal)
    for(let h=1;h+r<=25 && r*ranged+h*medic<=energy;h++)choices.push([...Array(r+h).fill(MOVE),...Array(r).fill(RANGED_ATTACK),...Array(h).fill(HEAL)]);
  const affordable=choices.map(body=>({body,cost:cost(body)})).filter(c=>c.cost<=energy)
    .sort((a,b)=>a.cost-b.cost||a.body.length-b.body.length);
  for(const {body} of affordable){
    const own=profile(/** @type {Creep} */ ({body:body.map(type=>({type,hits:100})),pos:{x:0,y:0},hits:body.length*100,ticksToLive:CREEP_LIFE_TIME}));
    if(holds(own,profiles,travel))return body;
  }
  return null;
}
/** @param {BodyPartConstant[]} body */
function cost(body){return body.reduce((sum,p)=>sum+BODYPART_COST[p],0);}
module.exports={medic,armed,armedProfile,profile,strength,targets,holds,needsRecovery,bodyFor,cost};
