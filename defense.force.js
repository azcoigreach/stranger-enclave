'use strict';
const threat=require('defense.threat');
const focus=require('defense.focus');
const config=require('core.config').defense;

/** @typedef {{profile:CombatProfile,body:BodyPartConstant[],cost:number}} Template */
/** @typedef {{profile:CombatProfile,eta:number,creep?:Creep,name?:string,request?:SpawnRequest,guard?:boolean}} Member */
/** @type {Map<string,Template[]>} */
const templates=new Map();

/** A small frontier per energy tier. Keep the strongest full-speed builds,
 * a cheap interceptor and a sustained-fire alternative. No body permutations.
 * @param {number} energy @param {number} incoming @param {boolean} melee */
function choices(energy,incoming,melee){
  const heals=Math.ceil(incoming/HEAL_POWER);
  const key=[energy,heals,melee].join('/');
  const cached=templates.get(key);if(cached)return cached;
  const limit=Math.floor(MAX_CREEP_SIZE/2);
  /** @type {Template[]} */
  const builds=[];
  /** @param {BodyPartConstant} weapon @param {number} heal @param {number} tough @param {number} [cap] */
  function add(weapon,heal,tough,cap=limit){
    const unit=BODYPART_COST[MOVE]+BODYPART_COST[weapon];
    const balance=energy-heal*(BODYPART_COST[MOVE]+BODYPART_COST[HEAL])-tough*(BODYPART_COST[MOVE]+BODYPART_COST[TOUGH]);
    const count=Math.min(cap,limit-heal-tough,Math.floor(balance/unit));
    if(count<=0)return;
    const body=[...Array(tough).fill(TOUGH),...Array(tough+heal+count).fill(MOVE),...Array(count).fill(weapon),...Array(heal).fill(HEAL)];
    const cost=threat.cost(body);
    if(builds.some(b=>b.body.length===body.length&&b.cost===cost&&b.body.includes(weapon)))return;
    const profile=threat.profile(/** @type {Creep} */ ({body:body.map(type=>({type,hits:100})),pos:{x:0,y:0}}));
    builds.push({profile,body,cost});
  }
  if(melee){add(ATTACK,0,0,1);add(ATTACK,0,0,2);add(ATTACK,0,0);add(ATTACK,0,2);}
  add(RANGED_ATTACK,0,0,1);
  add(RANGED_ATTACK,0,0);
  add(RANGED_ATTACK,1,0,2);
  add(RANGED_ATTACK,Math.max(1,heals),0);
  if(heals>1)add(RANGED_ATTACK,1,2);
  if(heals>0)add(HEAL,0,0,heals);
  if(templates.size>=config.cacheSize)templates.clear();
  templates.set(key,builds);
  return builds;
}

/** Minimum steady external healing to stay above the recovery floor.
 * Plain bodies use a linear budget. A boosted defender can lose its armor
 * during combat, so test its actual exposure before crediting mitigation.
 * @param {CombatProfile} p @param {number} raw @param {number} ticks
 * @param {number} self @param {number} available */
function needed(p,raw,ticks,self,available){
  const floor=p.maxHits*0.8;
  if(!p.armor)return Math.max(0,raw-self-(p.hits-floor)/ticks);
  if(!raw)return 0;
  let lo=0,hi=available+1;
  while(lo<hi){
    const aid=Math.floor((lo+hi)/2);
    let hits=p.hits;
    for(let t=0;t<ticks;t++){
      const next=focus.afterVolley(p,hits,raw,self+aid);
      if(next>=hits)break;
      hits=next;
      if(hits<floor)break;
    }
    if(hits<floor)lo=aid+1;
    else hi=aid;
  }
  return lo;
}

/** Credit only overlapping fire. Check the most exposed member against
 * concentrated fire, including melee closing time and the recovery threshold.
 * @param {DefenseFocus} f @param {CombatProfile} target @param {CombatProfile[]} foes @param {Member[]} team
 * @param {number} [deadline] */
function wins(f,target,foes,team,deadline=Infinity){
  const eta=Math.max(0,...team.map(m=>m.eta));
  const offense=team.reduce((n,m)=>n+(m.profile.ranged||m.profile.attack),0);
  if(!offense)return false;
  const finish=focus.finish(f,target,eta,offense);
  if(!Number.isFinite(finish)||finish>target.ttl||finish>=deadline)return false;
  const support=team.find(m=>!threat.armedProfile(m.profile));
  if(support&&support.profile.heal<foes.reduce((n,h)=>n+h.ranged,0))return false;
  // Direct fire can concentrate on any one fighter. Every melee attacker
  // takes retaliation independently, so charge it against the same medic.
  let retaliation=0,focused=0;
  for(const m of team){
    const p=m.profile;
    if(p.ttl<=finish+config.reserveTicks||m.request&&target.ttl<=eta+config.usefulTicks)return false;
    if(!threat.armedProfile(p))continue;
    const melee=!p.ranged;
    const incoming=foes.reduce((n,h)=>{
      const d=Math.max(Math.abs(target.x-h.x),Math.abs(target.y-h.y));
      const approach=h.move?Math.min(finish,Math.ceil(finish*h.move/Math.max(1,h.weight*2))):0;
      return n+(d<=6+approach?h.ranged:0)+(d<=2+approach&&(melee||h.move&&finish-eta>2)?h.attack:0);
    },melee?target.attack:0); // Contact retaliation is additional to the hostile intent.
    const exposure=Math.max(1,finish-eta)+(melee?2:0);
    const self=melee?0:p.heal,available=support?.profile.heal||0;
    if(p.hits<p.maxHits*0.8)return false;
    // A self-healer that takes net damage under overwhelming fire disengages.
    if(p.heal&&incoming>=p.heal&&exposure>1&&focus.afterVolley(p,p.hits,incoming,self)<p.hits)return false;
    const contact=melee?needed(p,target.attack,exposure,self,available):0;
    retaliation+=contact;
    focused=Math.max(focused,needed(p,incoming,exposure,self,available)-contact);
  }
  return retaliation+focused<=(support?.profile.heal||0);
}
module.exports={choices,wins};
