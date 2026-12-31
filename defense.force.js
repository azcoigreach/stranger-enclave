'use strict';
const threat=require('defense.threat');
const focus=require('defense.focus');
const config=require('core.config').defense;

/** @typedef {{profile:CombatProfile,body:BodyPartConstant[],cost:number}} Template */
/** @typedef {{profile:CombatProfile,eta:number,creep?:Creep,name?:string,request?:SpawnRequest,guard?:boolean,cover?:number,local?:boolean}} Member */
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
 * @param {number} self @param {number} available @param {number} [floor] */
function needed(p,raw,ticks,self,available,floor=p.maxHits*0.8){
  if(!p.armor)return Math.max(0,raw-self-(p.hits-floor)/ticks);
  if(!raw)return 0;
  let lo=0,hi=available+1;
  while(lo<hi){
    const aid=Math.floor((lo+hi)/2);
    let hits=p.hits;
    for(let t=0;t<ticks;t++){
      const next=focus.afterVolley(p,hits,raw,self+aid,t===0);
      if(next===hits)break;
      hits=next;
      if(hits<floor)break;
    }
    if(hits<floor)lo=aid+1;
    else hi=aid;
  }
  return lo;
}

/** @param {CombatProfile} a @param {CombatProfile} b */
function distance(a,b){return Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));}

/** @param {CombatProfile} h @param {number} ticks */
function approach(h,ticks){
  return h.move?Math.min(ticks,Math.ceil(ticks*h.move/Math.max(1,h.weight*2))):0;
}

/** A ranged mass attack hits multiple members in the same tick. Use the
 * observed spread, or the formation's engagement range for an incoming unit.
 * @param {Member} m @param {CombatProfile[]} foes @param {CombatProfile} target */
function splash(m,foes,target){
  return foes.reduce((sum,h)=>{
    const d=m.eta||m.request?Math.abs(distance(h,target)-(m.profile.attack?1:3)):distance(h,m.profile);
    return sum+Math.round(h.ranged*(d<=1?1:d===2?0.4:d===3?0.1:0));
  },0);
}

/** A medic takes direct fire, never contact retaliation. Count exposure while
 * waiting for partners, and trust rampart cover only at a settled position.
 * @param {Member} m @param {Member[]} team @param {CombatProfile} target
 * @param {CombatProfile[]} foes @param {number} finish */
function medicRisk(m,team,target,foes,finish){
  const p=m.profile;
  const settled=!m.request&&(!m.eta||m.local)&&team.every(a=>a===m||
    !a.eta&&!a.request&&a.creep?.room.name===m.creep?.room.name&&distance(a.profile,p)<=1);
  const ticks=Math.max(1,finish-(m.local||settled?0:m.eta));
  let close=0,ranged=0,pressure=0;
  for(const h of foes){
    // Incoming medics can end up anywhere adjacent to a range-three
    // attacker. A local medic is also exposed at its current position.
    const current=m.local||settled?distance(p,h):Infinity;
    const d=settled?current:Math.min(current,Math.max(0,distance(target,h)-4));
    const reach=approach(h,finish-1);
    if(d<=3+reach)ranged+=h.ranged;
    if(d<=1+reach){
      close+=h.attack;
      pressure+=Math.max(h.attack,h.dismantle);
    }
  }
  const decay=Math.ceil(ticks/RAMPART_DECAY_TIME)*RAMPART_DECAY_AMOUNT;
  if(settled&&(m.cover||0)>(pressure+ranged)*ticks+decay)
    return {direct:0,area:0,close:0,ranged:0,massAndMelee:0};
  // It must survive a volley spent healing someone else without losing any
  // of the HEAL power we credit, including when a HEAL part is at the front.
  const first=p.healAt?.findIndex(n=>n<p.heal)??-1;
  const floor=Math.max(p.maxHits*0.8,first<0?1:p.maxHits-first*100+1);
  if(focus.afterVolley(p,p.hits,close+ranged,0)<floor)return;
  const cost=(/** @type {number} */ raw)=>needed(p,raw,ticks,0,p.heal,floor);
  const mass=splash(m,foes,target);
  return {direct:cost(close+ranged),area:cost(mass),close:cost(close),ranged:cost(ranged),
    massAndMelee:cost(mass+close)};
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
  if(support&&!support.profile.heal)return false;
  const available=support?.profile.heal||0;
  const risk=support&&medicRisk(support,team,target,foes,finish);
  if(support&&(!risk||risk.direct>available))return false;
  // Direct fire can concentrate on any one fighter. Every melee attacker
  // takes retaliation independently, so charge it against the same medic.
  let retaliation=0,focused=risk?.direct||0,area=risk?.area||0;
  let massFocus=(risk?.massAndMelee||0)-area;
  for(const m of team){
    const p=m.profile;
    if(p.ttl<=finish+config.reserveTicks||m.request&&target.ttl<=eta+config.usefulTicks)return false;
    if(p.hits<p.maxHits*0.8)return false;
    if(m===support)continue;
    if(!threat.armedProfile(p))return false;
    const melee=!p.ranged;
    const counter=melee?target.attack:0;
    let close=0,ranged=0;
    for(const h of foes){
      const d=distance(target,h)-approach(h,finish);
      if(d<=6)ranged+=h.ranged;
      if(d<=2&&(melee||h.move&&finish-eta>2))close+=h.attack;
    }
    const incoming=counter+close+ranged;
    const exposure=Math.max(1,finish-eta)+(melee?2:0);
    const self=melee?0:p.heal;
    // A self-healer that takes net damage under overwhelming fire disengages.
    if(p.heal&&incoming>=p.heal&&exposure>1&&focus.afterVolley(p,p.hits,incoming,self)<p.hits)return false;
    // A local fighter already in range takes fire before the team forms.
    // Charge those volleys without a distant medic, then carry the damage
    // forward into the joint engagement. No travel-time loop for plain bodies.
    let ready=p;
    if(m.local&&eta>0){
      let fire=0;
      for(const h of foes){
        const d=distance(p,h);
        if(d<=3)fire+=h.ranged;
        if(d<=1)fire+=h.attack;
      }
      if(fire>self){
        const floor=p.maxHits*0.8;
        let hits=p.hits;
        if(!p.armor)hits-=(fire-self)*eta;
        else for(let t=0;t<eta&&hits>=floor;t++){
          const next=focus.afterVolley(p,hits,fire,self,t===0);
          if(next>=hits)break;
          hits=next;
        }
        if(hits<floor)return false;
        if(hits<p.hits)ready={...p,hits,observedHits:undefined};
      }
    }
    const cost=(/** @type {number} */ raw)=>needed(ready,raw,exposure,self,available);
    if(!risk){
      if(cost(incoming)>0)return false;
      continue;
    }
    const contact=cost(counter);
    retaliation+=contact;
    // Melee and ranged intents can focus one defender or split between
    // the fighter and medic. Contact retaliation applies in every case.
    focused=Math.max(focused,cost(incoming)-contact,
      cost(counter+ranged)-contact+risk.close,cost(counter+close)-contact+risk.ranged);
    // Mass fire hits everyone at once. One member can also take melee.
    const mass=counter+splash(m,foes,target);
    const shared=cost(mass);
    area+=shared;
    massFocus=Math.max(massFocus,cost(mass+close)-shared);
  }
  return Math.max(retaliation+focused,area+massFocus)<=available;
}
module.exports={choices,wins};
