'use strict';
const territory=require('territory.policy');
const survey=require('operations.survey');
const intel=require('territory.intel');
const config=require('core.config');

/** Read-only snapshot. Build from current room visibility and the last saved observations,
 * including after a global reset before the next scout assignment. */
function report(){
  const m=Memory.enclave;
  if(!m)return null;
  const {reach,objective,slots,work}=survey.plan(m),username=intel.username();
  const corridors=require('territory.highway').corridors(m,objective.homes);
  const cutoff=Game.time-require('core.config').intervals.scoutEvidence;
  const incidents=Object.fromEntries(Object.entries(m.survey?.incidents||{}).filter(([,v])=>v.tick>cutoff));
  const names=territory.rooms(m.block);
  const ring=[];
  for(let x=m.block.minX-1;x<=m.block.maxX+1;x++)for(let y=m.block.minY-1;y<=m.block.maxY+1;y++){
    const n=territory.roomName(x,y);
    if(territory.highway(n,m.block))ring.push(n);
  }
  const limits=config.intervals;
  const actors=Object.values(Game.creeps).filter(c=>c.memory.role==='scout');
  const cpu=Game.cpu.bucket<config.minimumBucket||actors.some(c=>c.memory.task==='SCOUT_DEFERRED_CPU');
  /** @param {string} name */
  const describe=name=>{
    const info=m.intel[name],visible=!!Game.rooms[name],owned=!!Game.rooms[name]?.controller?.my;
    const age=info?Game.time-info.lastSeen:null,steps=reach[name];
    const threshold=survey.horizon(name,steps,objective);
    const restricted=!intel.probe(info,username);
    const status=owned?'owned':restricted?'restricted':steps===undefined?'unreachable':visible?'visible':
      age===null?'unknown':age>threshold?'stale':'fresh';
    const observation=m.survey?.observations?.[name];
    const lease=m.survey?.leases[name];
    const danger=info?.unsafeUntil||0;
    const adjacent=Object.values(Game.map.describeExits(name)||{}).filter(n=>territory.operational(n,m.block));
    const approaches=adjacent.map(from=>{
      const edge=from+'/'+name;
      const blocked=actors.filter(c=>(c.memory.scoutBlockedExits?.[edge]||0)>Game.time)
        .map(c=>({scout:c.name,until:c.memory.scoutBlockedExits?.[edge]}));
      const prior=m.intel[from],risk=require('operations.risk');
      const restriction=!require('territory.routes').transit(from,m)?'CLOSED':
        prior&&risk.tower(prior)?'TOWER':prior&&!risk.allowed(prior)?prior.npc?'NPC':'DANGER':
        reach[from]===undefined?'UNREACHABLE':undefined;
      return {from,restriction,observed:prior?.lastSeen,phase:prior?.npcState?.phase,
        probeAfter:restriction==='TOWER'?prior.lastSeen+limits.scoutEvidence:undefined,
        steps:reach[from],until:m.survey?.edges[edge],blocked,
        wall:m.intel[from]?.wallAccess?.blocked.some(g=>g.id==='exit/'+from+'/'+name),
        unsafeUntil:m.intel[from]?.unsafeUntil};
    });
    const reason=!require('territory.routes').transit(name,m)?'CLOSED':
      observation?.tick===Game.time?'OBSERVING':restricted?info?.npc?'NPC':info?.scoutTower?'TOWER':'DANGER':
      owned||visible?'VISIBLE':lease?'LEASED':!adjacent.length?'NO_EXITS':
      steps===undefined?'NO_SAFE_ROUTE':age!==null&&age<=threshold?'FRESH':
      cpu?'DEFERRED_CPU':!work.includes(name)?'NO_SPONSOR':m.campaign?.recon===name?'CAMPAIGN':'QUEUED';
    const next=Game.time+limits.survey;
    const retryAt=reason==='FRESH'?info.lastSeen+threshold:reason==='DEFERRED_CPU'?Game.time+1:
      reason==='TOWER'?info.lastSeen+limits.scoutEvidence:reason==='DANGER'&&danger>Game.time?danger:
      reason==='CAMPAIGN'?Math.max(Game.time+1,m.survey?.campaignAfter||0):
      Math.min(next,...approaches.map(a=>a.until||0).filter(t=>t>Game.time));
    const sightings=require('territory.highway').read(info);
    return {name,reason,observation,observerRetry:m.survey?.observerRetry?.[name],sightings,
      safeRoute:sightings?corridors[name]:undefined,
      retryAt:reason==='OBSERVING'?Game.time+1:retryAt,steps,travelEstimate:steps===undefined?null:steps*limits.scoutHop,
      approaches:!owned&&(!visible||restricted)?approaches:undefined,wallCount:info?.wallAccess?.walls.length,
      lastSeen:info?.lastSeen,vision:info?.vision,surveyAge:info?.surveyAt===undefined?null:Game.time-info.surveyAt,
      surveyDue:info?.surveyDue,surveyReason:!info?'UNSEEN':!info.surveyDue||info.surveyDue<=Game.time?'NEEDS_VISION':'AGE',
      incident:info?.scoutIncident&&info.scoutIncident.tick>cutoff?info.scoutIncident:undefined,sector:survey.sector(name,m.block),age,threshold,status,visible,owned,reachable:steps!==undefined,
      requested:objective.priority.has(name)||objective.strategic.has(name)||m.campaign?.recon===name,lease:m.survey?.leases[name]};
  };
  const rooms=names.map(describe);
  /** Counts span the fixed geography even when vision is unreachable.
   * @param {typeof rooms} rows */
  function coverage(rows){
    const unseen=rows.filter(r=>r.age===null).length;
    const fresh=rows.filter(r=>r.age!==null&&r.age<=r.threshold).length;
    return {total:rows.length,seen:rows.length-unseen,unseen,fresh,stale:rows.length-unseen-fresh,
      blocked:rows.filter(r=>!r.reachable).length,unknowns:rows.filter(r=>r.age===null).map(r=>r.name)};
  }
  const perimeter=ring.map(describe);
  /** @param {typeof rooms} rows */
  const summarize=rows=>{
    const reachable=rows.filter(r=>r.reachable),seen=reachable.filter(r=>r.age!==null);
    return {total:rows.length,reachable:reachable.length,known:seen.length,coverage:reachable.length?100*seen.length/reachable.length:null,
      fresh:reachable.filter(r=>r.age!==null&&r.age<=r.threshold).length,stale:reachable.filter(r=>r.age!==null&&r.age>r.threshold).length,
      unknown:rows.filter(r=>r.age===null).length,unreachable:rows.filter(r=>!r.reachable).length,
      restricted:rows.filter(r=>r.status==='restricted').length};
  };
  const scouts=Object.values(Game.creeps).filter(c=>c.memory.role==='scout').map(c=>({name:c.name,home:c.memory.home,
    room:c.room.name,x:c.pos.x,y:c.pos.y,ttl:c.ticksToLive,target:c.memory.targetRoom,task:c.memory.task,
    lastArrival:c.memory.lastArrival&&{...c.memory.lastArrival},
    assignmentAge:c.memory.scoutSince===undefined?null:Game.time-c.memory.scoutSince,
    strandedSince:c.memory.surveyStrandedSince,movement:c.memory.moveReason,progress:c.memory.surveyTrack,blocked:c.memory.scoutBlockedExits,retries:c.memory.surveyRetries}));
  const sponsors=objective.homes.map(home=>{
    const desired=slots.filter(s=>s.home===home).length;
    const present=scouts.filter(s=>s.home===home),spawn=Object.values(Game.spawns).some(s=>s.room.name===home&&!s.spawning);
    const record=m.colonies[home],reason=record?.reason,room=Game.rooms[home];
    const health=room?.find(FIND_HOSTILE_CREEPS).some(require('defense.threat').armed)?'HOME_THREAT':
      room?.controller&&room.controller.ticksToDowngrade<5000?'DOWNGRADE':
      room&&survey.infrastructureBusy(room,record,room.find(FIND_STRUCTURES))?'ESSENTIAL_INFRASTRUCTURE':null;
    return {home,desired,scouts:present.length,lastArbitration:reason,
      higherPrioritySince:record?.scoutSuppressedSince,lastCpuDeferral:record?.scoutDeferred,status:Game.cpu.bucket<config.minimumBucket?'LOW_BUCKET':record?.scoutDeferred===Game.time?'DEFERRED_CPU':health?health:record?.scoutSuppressedSince!==undefined&&Game.time-record.scoutSuppressedSince>=50?'HIGHER_SPAWN_PRIORITY':!desired?'NO_ASSIGNED_TERRITORY':
        present.filter(s=>(s.ttl??CREEP_LIFE_TIME)>75).length>=desired?'STAFFED':!spawn?'SPAWN_BUSY_OR_MISSING':reason||'AWAITING_ARBITRATION'};
  });
  const map=[];
  for(let y=m.block.minY;y<=m.block.maxY;y++){
    const row=[];
    for(let x=m.block.minX;x<=m.block.maxX;x++){
      const r=rooms.find(r=>r.name===territory.roomName(x,y));
      row.push(!r?'?':r.owned?'O':r.visible?'V':r.status==='restricted'?'R':!r.reachable?'X':r.age===null?'?':String(r.age));
    }
    map.push(row.join(' '));
  }
  const outstanding=rooms.filter(r=>r.reachable&&!r.owned&&(r.age===null||r.age>r.threshold));
  outstanding.sort((a,b)=>(b.age??Infinity)-(a.age??Infinity)||a.name.localeCompare(b.name));
  return {tick:Game.time,...summarize(rooms),interior:coverage(rooms),perimeter:{...coverage(perimeter),rooms:perimeter},scouts,assignments:m.survey?.leases||{},sectors:[0,1,2,3].map(id=>({id,...summarize(rooms.filter(r=>r.sector===id))})),
    oldestOutstanding:outstanding[0]||null,loops:m.survey?.loops||0,blockedEdges:m.survey?.edges||{},incidents,sponsors,map,rooms};
}
module.exports={report};
