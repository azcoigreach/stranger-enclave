'use strict';
const routes=require('territory.routes');
const movement=require('movement.remote');
const intel=require('territory.intel');
const survey=require('operations.survey');

/** @param {Creep} creep @param {BotMemory} memory @param {WorkerTurn} [work] */
function run(creep,memory,work={}){
  if(creep.spawning)return;
  const jobs=work.assignments ||= require('core.assignments').create(memory,work.evacuated);
  if(jobs.taken(creep.name))return;
  const cm=creep.memory,previous=cm.targetRoom,state=survey.clean(memory);
  const lease=previous&&state.leases[previous];
  // Unbound legacy destinations can still migrate. A revoked lease cannot.
  const cancelled=!!previous&&cm.surveyOwner!==undefined&&
    (cm.surveyOwner!==creep.id||!lease||lease.scout!==creep.name);
  if(cancelled){
    survey.release(creep,memory);
    jobs.end(creep.name,'INVALID');
  }else if(lease&&lease.scout===creep.name){
    cm.surveyOwner=creep.id;
    if(previous===creep.room.name){
      cm.lastArrival={type:'SURVEY',room:previous,tick:Game.time};
      jobs.end(creep.name,'COMPLETE');
    }
  }
  step(creep,memory,state,cancelled);
  const target=cm.targetRoom,active=target&&state.leases[target];
  if(target&&active&&active.scout===creep.name)jobs.mission(creep,'SURVEY',target,active.since);
  else jobs.end(creep.name,cm.task==='SCOUT_RETREAT'?'PREEMPTED':'INVALID');
}

/** @param {Creep} creep @param {BotMemory} memory @param {RegionalSurvey} state @param {boolean} cancelled */
function step(creep,memory,state,cancelled){
  const cm=creep.memory,home=cm.home||'',here=creep.room.name;
  const username=intel.username(),info=memory.intel[here];
  for(const map of [cm.scoutBlocked,cm.scoutBlockedExits])if(map)
    for(const [key,end] of Object.entries(map))if(end<=Game.time)delete map[key];
  if(cm.scoutApproaches)for(const [edge,record] of Object.entries(cm.scoutApproaches))
    if(cm.scoutBlockedExits?.[edge]!==record.until)delete cm.scoutApproaches[edge];
  survey.progress(creep,memory);
  const track=cm.surveyTrack;
  if(track&&track.recovery?.action!=='BACKTRACK')delete track.recovery;
  const danger=require('operations.risk').watch(creep,memory);
  const keeper=require('movement.keeper');
  if(info&&keeper.permitted(info)&&keeper.escape(creep,info))return;
  const campaign=state.leases[here]?.scout===creep.name&&state.leases[here].kind==='campaign'&&memory.campaign?.recon===here;
  if((here!==home||!creep.room.controller?.my)&&info&&(danger||!routes.scoutThrough(info,username)||(campaign&&!intel.safe(info,username,false)))){
    if(track){delete track.recovery;delete track.pendingReturn;}
    const entry=cm.surveyTrack?.crossings.slice(-1)[0];
    const armed=!!(info.npc||info.hostiles?.some(require('defense.threat').armedProfile)||require('operations.risk').tower(info));
    let delay=500;
    if(campaign){
      if(armed){
        delay=survey.dangerRetry(state,here);
      }else{delete state.campaignDanger;delay=250;}
      state.campaignAfter=Game.time+delay;
    }
    if(entry?.tick===Game.time&&(!campaign||armed))survey.blockEdge(creep,memory,entry.from,here,'UNSAFE_ENTRY',delay);
    survey.release(creep,memory);
    let refuge=home;
    if(!Game.rooms[home]?.controller?.my){
      const distances=survey.distances(memory,[here],state.edges);
      refuge=Object.keys(distances).filter(n=>routes.canReturn(here,n,memory)).sort((a,b)=>distances[a]-distances[b])[0];
    }
    cm.task='SCOUT_RETREAT';
    const result=refuge?movement.travel(creep,refuge,memory,true):ERR_NO_PATH;
    if(danger&&result!==OK&&!creep.fatigue)
      require('defense.movement').disengage(creep,creep.room.find(FIND_HOSTILE_CREEPS));
    return;
  }
  let target=cm.targetRoom;
  const lease=target&&state.leases[target];
  const observed=target?memory.intel[target]?.lastSeen:undefined;
  const refreshed=observed!==undefined&&(lease?observed>=lease.since:Game.time-observed<=250);
  if(target&&(target===here||refreshed||
    lease&&lease.scout!==creep.name||cm.scoutSince!==undefined&&Game.time-cm.scoutSince>300&&Game.time-(cm.surveyTrack?.advanced??cm.scoutSince)>require('core.config').intervals.scoutProgress)){
    if(lease&&lease.kind==='campaign')state.campaignAfter=Game.time+250;
    survey.release(creep,memory);target=undefined;
  }
  // Always settle the border before selecting another approach, including campaign reconnaissance.
  const {x,y}=creep.pos;
  if(x===0||x===49||y===0||y===49){
    cm.task='SCOUT_ENTER';
    const result=movement.enterRoom(creep,memory);
    if(result===ERR_NO_PATH&&cm.moveReason==='NO_COMPLETE_ROUTE'){
      const side=x===0?7:x===49?3:y===0?1:5;
      const from=Game.map.describeExits(here)?.[side];
      if(from)survey.blockEdge(creep,memory,from,here,'BLOCKED_ENTRY');
    }
    return;
  }
  if(memory.defense?.rooms[here]?.reason==='VERIFYING_CLEARANCE'){
    survey.release(creep,memory);cm.task='VERIFY_MINE_CLEARANCE';return;
  }
  if(target&&!lease&&!survey.claim(creep,memory,target,'priority')){
    survey.release(creep,memory);target=undefined;
  }
  if(target&&state.leases[target]?.kind!=='campaign'&&!movement.route(here,target,memory,home,true,routes.scoutBlocks(memory,cm),creep.name)){
    survey.retry(creep,target,100);
    survey.release(creep,memory);target=undefined;
  }
  if((creep.ticksToLive??CREEP_LIFE_TIME)<=10){
    survey.release(creep,memory);cm.task='SCOUT_HANDOFF';return;
  }
  let choice;
  if(!target&&!cancelled&&track?.recovery?.action!=='BACKTRACK'){
    if(!require('core.runtime').optionalWorkAllowed()){cm.task='SCOUT_DEFERRED_CPU';return;}
    choice=survey.choose(creep,memory);target=cm.targetRoom;
  }
  if(!target){
    // An active return owns one crossing even if a sponsor reappears.
    if(track?.recovery?.action==='BACKTRACK')return recover(creep,memory,state);
    if(require('territory.policy').highway(here,memory.block)&&routes.canReturn(here,cm.home||'',memory)){
      // The survey already traversed the directed graph for this scout.
      if(choice&&choice.paths[cm.home||'']===undefined&&track){
        cm.task='SCOUT_WAIT_ROUTE';
        track.recovery={reason:'NO_ROUTE_HOME',action:'RECHECK',to:cm.home,retryAt:nextCheck(creep,memory)};
      }else{
        cm.task='SCOUT_RETREAT';
        const result=movement.travel(creep,cm.home||'',memory,true);
        if(result===ERR_NO_PATH&&track){
          cm.task='SCOUT_WAIT_ROUTE';
          const next=cm.moveGoal?.roomName;
          if(next&&next!==here&&cm.moveGoal?.tick===Game.time&&cm.moveReason==='NO_COMPLETE_ROUTE'){
            survey.blockEdge(creep,memory,here,next,'BLOCKED_APPROACH');
            track.recovery={reason:'RETURN_BLOCKED',action:'RECHECK',to:next,retryAt:cm.scoutBlockedExits?.[here+'/'+next]};
          }else track.recovery={reason:'NO_ROUTE_HOME',action:'RECHECK',to:cm.home,retryAt:nextCheck(creep,memory)};
        }
      }
    }else{
      const entry=track?.crossings.slice(-1)[0];
      if(track&&entry?.to===here&&keeper.permitted(info))track.pendingReturn=entry.from;
      recover(creep,memory,state);
    }
    return;
  }
  if(track){delete track.recovery;delete track.returnedFrom;delete track.pendingReturn;}
  if(state.leases[target]?.kind==='campaign'){
    if(memory.campaign?.recon===target&&memory.campaign.phase!=='recovery'){
      const path=choice?.probe||survey.reconPath(creep.pos,memory,cm.home||'',target,cm.scoutBlockedExits);
      if(path?.path.length){
        const step=path.path.find(p=>p.roomName!==here);
        if(!step||!(state.edges[here+'/'+step.roomName]>Game.time)){
          cm.task='CAMPAIGN_RECON';cm.moveGoal={x:25,y:25,roomName:step?.roomName||target,range:20,tick:Game.time};
          cm.lastMove=creep.moveByPath(path.path);cm.moveReason=cm.lastMove===OK?'FOLLOW_ROUTE':'PATH_REJECTED';return;
        }
      }
    }
    if(Object.keys(cm.scoutBlockedExits||{}).length)survey.retry(creep,target,100);
    else state.campaignAfter=Game.time+100;
    survey.release(creep,memory);cm.task='SCOUT_WAIT_ROUTE';
    if(track)track.recovery={reason:'CAMPAIGN_PATH_LOST',action:'RECHECK',to:target};
    return;
  }
  cm.task='SCOUT_'+target;
  const result=movement.travel(creep,target,memory,true);
  const next=cm.moveGoal?.roomName;
  if(result===ERR_BUSY&&cm.moveReason==='WAIT_DANGER'&&cm.moveGoal?.tick===Game.time&&
      track&&keeper.permitted(info)){
    const entry=track.crossings.slice(-1)[0];
    if(entry?.to===here&&entry.from!==next){
      survey.retry(creep,target,require('core.config').intervals.scoutStall);
      survey.release(creep,memory);track.pendingReturn=entry.from;
      return recover(creep,memory,state);
    }
  }
  if(result===ERR_NO_PATH&&cm.moveGoal?.tick===Game.time&&cm.moveReason==='NO_COMPLETE_ROUTE'&&next)
    survey.blockEdge(creep,memory,here,next,'BLOCKED_APPROACH');
}

// Diagnostic only. A new opening can still trigger action before a deadline.
// A fixed return has one exit. Without a home route, report the first known
// expiry among adjacent directions after combining all blocks on each.
/** @param {Creep} creep @param {BotMemory} m @param {string} [destination] */
function nextCheck(creep,m,destination){
  const here=creep.room.name;
  let earliest=Infinity;
  for(const to of destination?[destination]:Object.values(Game.map.describeExits(here)||{})){
    if(!routes.transit(to,m))continue;
    const edge=here+'/'+to,info=m.intel[to];
    const end=Math.max(m.survey?.edges[edge]||0,creep.memory.scoutBlockedExits?.[edge]||0,
      info?.unsafeUntil||0);
    if(end>Game.time)earliest=Math.min(earliest,end);
  }
  return earliest===Infinity?undefined:earliest;
}

// An idle scout need not undo an ordinary survey. Recover only after an
// approach failed in this room and no reachable assignment was available.
/** @param {Creep} creep @param {BotMemory} m @param {RegionalSurvey} state */
function recover(creep,m,state){
  const cm=creep.memory,t=cm.surveyTrack,here=creep.room.name;
  cm.task='SCOUT_WAIT_ROUTE';
  if(!t)return;
  const entry=t.crossings[t.crossings.length-1],to=entry?.from;
  if(t.returnedFrom&&t.returnedFrom===to){
    t.recovery={reason:'RETURN_COMPLETE',action:'RECHECK',to};return;
  }
  const failure=Object.keys(cm.scoutBlockedExits||{}).some(key=>key.startsWith(here+'/'));
  if(!to||entry.to!==here||(!failure&&t.pendingReturn!==to&&t.recovery?.action!=='BACKTRACK')){
    t.recovery={reason:failure?'NO_ENTRY':'NO_OBJECTIVE',action:'RECHECK'};return;
  }
  // Preserve the intended crossing independently of the transient report.
  // The last physical block may expire before this turn's cleanup.
  t.pendingReturn=to;
  const edge=here+'/'+to;
  // The arrival proves access to a new side of this room. Only reconsider
  // an older physical failure on that exact return. A failed probe writes
  // a new timestamp, so the same crossing cannot trigger a second retry.
  const old=cm.scoutApproaches?.[edge],destination=m.intel[to];
  if(old&&old.tick<entry.tick&&cm.scoutBlockedExits?.[edge]===old.until&&
      (state.edges[edge]||0)<=Game.time&&destination&&routes.transit(to,m)&&
      routes.scoutThrough(destination,intel.username())&&!creep.fatigue){
    delete cm.scoutBlockedExits[edge];
    delete cm.scoutApproaches?.[edge];
  }
  const retryAt=Math.max(state.edges[edge]||0,cm.scoutBlockedExits?.[edge]||0);
  if(retryAt>Game.time){
    t.recovery={reason:'RETURN_BLOCKED',action:'RECHECK',to,retryAt:nextCheck(creep,m,to)};return;
  }
  const started=t.recovery?.started??Game.time;
  const limits=require('core.config').intervals,waiting=survey.delayed(creep,to);
  if(!creep.fatigue&&Game.time-Math.max(started,t.moved)>=(waiting?limits.scoutProgress:limits.scoutStall)){
    const reason=waiting?'RETURN_BUSY':'RETURN_STALLED';
    survey.blockEdge(creep,m,here,to,reason,waiting?limits.scoutStall:undefined);
    t.recovery={reason,action:'RECHECK',to,retryAt:cm.scoutBlockedExits?.[edge]};return;
  }
  const result=movement.backtrack(creep,to,m);
  if(result===ERR_NO_PATH){
    if(cm.moveGoal?.tick===Game.time&&cm.moveReason==='NO_COMPLETE_ROUTE'){
      survey.blockEdge(creep,m,here,to,'BLOCKED_APPROACH');
      t.recovery={reason:'RETURN_BLOCKED',action:'RECHECK',to,retryAt:cm.scoutBlockedExits?.[edge]};
    }else t.recovery={reason:'RETURN_UNSAFE',action:'RECHECK',to,retryAt:nextCheck(creep,m,to)};
    return;
  }
  cm.task='SCOUT_BACKTRACK';
  t.recovery={reason:'NO_REACHABLE_OBJECTIVE',action:'BACKTRACK',to,started};
}
module.exports={run};
