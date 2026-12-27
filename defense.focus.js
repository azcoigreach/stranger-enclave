'use strict';
const config=require('core.config').defense;

/** @param {CombatProfile} target @param {CombatProfile[]} enemies */
function healing(target,enemies){
  return enemies.reduce((sum,h)=>{
    const range=Math.max(Math.abs(h.x-target.x),Math.abs(h.y-target.y));
    return sum+(range<=1?h.heal:range<=3?h.heal*RANGED_HEAL_POWER/HEAL_POWER:0);
  },0);
}

/** @param {StructureTower} tower @param {CombatProfile} target */
function damage(tower,target){
  const range=tower.pos.getRangeTo(target.x,target.y);
  // Match the processor's operation order before flooring (range 17 is 240).
  const distance=Math.max(0,Math.min(range,TOWER_FALLOFF_RANGE)-TOWER_OPTIMAL_RANGE);
  let power=TOWER_POWER_ATTACK-TOWER_POWER_ATTACK*TOWER_FALLOFF*distance/(TOWER_FALLOFF_RANGE-TOWER_OPTIMAL_RANGE);
  for(const effect of tower.effects||[]){
    if(effect.effect===PWR_DISRUPT_TOWER||effect.effect===PWR_OPERATE_TOWER){
      const factors=POWER_INFO[effect.effect].effect;
      if(Array.isArray(factors))power*=factors[(effect.level||1)-1];
    }
  }
  return Math.floor(power);
}

/** Only accepted transfers are credited, starting next tick. A tower exposed to
 * dismantling may break before its tank runs dry. @param {TowerFire} t */
function end(t){
  const start=t.shots?0:1;
  const shots=Math.floor((t.energy+t.incoming)/TOWER_ENERGY_COST);
  return shots&&t.life>start?Math.min(t.life,start+shots):0;
}

/** The engine pools raw attacks, absorbs them front to back, rounds the
 * total prevented damage once, then heals before checking for death. Hits
 * fill from the back only after a change to the observed hit total.
 * @param {CombatProfile} p @param {number} hits @param {number} raw @param {number} heal
 * @param {boolean} [observed] Still using the original part layout. */
function afterVolley(p,hits,raw,heal,observed=hits===p.hits){
  let saved=0;
  if(p.armor&&raw){
    const layout=observed?p.observedHits:undefined;
    const first=layout?0:p.armor.length-Math.ceil(hits/100);
    let left=raw;
    for(let i=first;i<p.armor.length&&left>0;i++){
      const ratio=p.armor[i];
      const part=layout?layout[i]:i===first?(hits-1)%100+1:100;
      const absorbed=Math.min(left,part/ratio);
      saved+=absorbed*(1-ratio);
      left-=absorbed;
    }
  }
  return Math.min(p.maxHits,hits-raw+Math.round(saved)+heal);
}

/** Piecewise constant fire between arrivals and exhaustion. Even before
 * focus switches to this target, its lost parts can be healed back.
 * @param {DefenseFocus} f @param {CombatProfile} p @param {number} eta
 * @param {number} offense @param {number} [offset]
 * @param {number} [survivingHeal] Healing still available after earlier kills. */
function finish(f,p,eta,offense,offset=0,survivingHeal=f.heal){
  if(f.protected||offset>=p.ttl)return Infinity;
  let hits=p.hits,time=0,observed=true;
  const stops=[1,offset,eta,...f.towers.map(end),p.ttl].sort((a,b)=>a-b);
  for(const stop of stops){
    if(stop<=time)continue;
    const power=time<offset?0:f.towers.reduce((n,t)=>n+(time<end(t)&&(time||t.shots)?t.damage:0),time>=eta?offense:0);
    const healing=time<offset?f.heal:survivingHeal;
    if(!p.armor&&!p.healAt){
      const net=power-healing;
      if(net>0&&hits<=net*(stop-time))return time+Math.ceil(hits/net);
      hits=Math.min(p.maxHits,hits-net*(stop-time));
    }else{
      // Only these bodies can change mitigation or healing between volleys.
      for(let tick=time;tick<stop;tick++){
        // The observed healing sum already excludes all inactive HEAL parts.
        const heal=!observed&&p.healAt?healing-p.heal+p.healAt[p.healAt.length-Math.ceil(hits/100)]:healing;
        const next=afterVolley(p,hits,power,heal,observed);
        if(next<=0)return tick+1;
        if(next===hits)break;
        observed=false;
        hits=next;
      }
    }
    time=stop;
    if(time>=p.ttl)break;
  }
  return Infinity;
}

/** @param {ColonySnapshot} colony @param {CombatProfile[]} enemies @param {string} [last] */
function assess(colony,enemies,last){
  const assets=colony.structures.filter(s=>('my' in s&&s.my)||String(s.structureType)==='terminalNode');
  const towers=assets.flatMap(t=>{
    if(t.structureType!==STRUCTURE_TOWER||t.isActive?.()===false)return [];
    const energy=t.store.getUsedCapacity(RESOURCE_ENERGY);
    const incoming=colony.towerTransfers?.get(t.id)||0;
    const pressure=enemies.reduce((n,p)=>{
      const d=t.pos.getRangeTo(p.x,p.y);
      return n+(d<=1?Math.max(p.attack,p.dismantle):0)+(d<=3?p.ranged:0);
    },0);
    const cover=assets.find(s=>s.structureType===STRUCTURE_RAMPART&&t.pos.getRangeTo(s)===0);
    const life=pressure&&t.hits?Math.ceil((t.hits+(cover?.hits||0))/pressure):CREEP_LIFE_TIME;
    return [{t,energy,shots:Math.floor(energy/TOWER_ENERGY_COST),incoming,life}];
  });
  const workers=colony.workers.filter(c=>['miner','hauler','distributor'].includes(c.memory.role||''));
  const ranked=enemies.map(p=>{
    let danger=p.attack||p.ranged?1:0;
    for(const a of assets){
      const d=a.pos.getRangeTo(p.x,p.y);
      if(d<=1&&(p.attack||p.dismantle)||d<=3&&p.ranged){
        const kind=String(a.structureType);
        danger=Math.max(danger,kind==='spawn'?5:kind==='tower'?4:
          ['storage','terminal','terminalNode'].includes(kind)?3:2);
      }
    }
    if(danger===1&&workers.some(c=>c.pos.getRangeTo(p.x,p.y)<=(p.ranged?3:1)))danger=2;
    const protectedTile=colony.structures.some(s=>s.structureType===STRUCTURE_RAMPART&&!s.my&&s.pos.getRangeTo(p.x,p.y)===0);
    const bank=towers.map(({t,...data})=>({id:t.id,...data,damage:damage(t,p)}));
    const fire=bank.reduce((n,t)=>n+(t.shots?t.damage:0),0);
    /** @type {DefenseFocus} */
    const focus={id:p.id,heal:healing(p,enemies),towers:bank,fire,kill:null,protected:protectedTile,danger};
    const kill=finish(focus,p,0,0);
    if(Number.isFinite(kill))focus.kill=kill;
    const score=kill-(last===p.id?config.focusTolerance:0);
    return {focus,p,score};
  });
  // Prefer a funded kill, then immediate danger. A healer breaking a stalemate
  // is worth focusing when the attacker can't be killed through its support.
  ranked.sort((a,b)=>Number(a.focus.protected)-Number(b.focus.protected)||
    Number(Boolean(b.focus.danger||b.p.heal))-Number(Boolean(a.focus.danger||a.p.heal))||
    Number(b.focus.kill!==null)-Number(a.focus.kill!==null)||
    Number(b.focus.danger>=2)-Number(a.focus.danger>=2)||
    a.score-b.score||b.focus.danger-a.focus.danger||b.p.heal-a.p.heal||
    a.p.effectiveHits-b.p.effectiveHits||a.p.id.localeCompare(b.p.id));
  let offset=0,holds=true,survivors=enemies;
  for(const {focus,p} of ranked){
    if(!focus.danger&&!p.heal)continue;
    // An isolated medic cannot damage the colony. Never buy a fighter solely
    // to chase it after its offensive partner dies.
    if(!focus.danger&&offset>0)continue;
    offset=finish(focus,p,0,0,offset,survivors===enemies?focus.heal:healing(p,survivors));
    if(p.heal)survivors=survivors.filter(h=>h!==p);
    if(!Number.isFinite(offset)){holds=false;break;}
  }
  return {ranked,holds};
}
module.exports={assess,finish,healing,end,afterVolley};
