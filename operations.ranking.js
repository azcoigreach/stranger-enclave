'use strict';
const economics = require('economy.budget');
const movement = require('movement.remote');
const territory = require('territory.policy');
const intel = require('territory.intel');
const runtime = require('core.runtime');
const config = require('core.config');

/** @param {ColonyRecord} record */
function operations(record) {
  const state = record.expansion;
  return state?.remotes ?? (state?.remote ? [state.remote] : []);
}

/** One sponsor supplies the room-level reservation and arbitrates all its sources.
 * Resolve overlapping legacy records in stable home order.
 * @param {BotMemory} memory @param {string} room */
function sponsor(memory, room) {
  return Object.keys(memory.colonies).sort().find(home =>
    Game.rooms[home]?.controller?.my &&
    operations(memory.colonies[home]).some(op => op.room === room));
}

/** @param {IntelSource} source @param {boolean} reserve */
function income(source, reserve) {
  return (reserve ? SOURCE_ENERGY_CAPACITY : Math.min(source.capacity,SOURCE_ENERGY_NEUTRAL_CAPACITY)) / ENERGY_REGEN_TIME;
}

/** Keep completed path work across CPU deferrals; never commit a partial ranking.
 * @type {Map<string,{tick:number, distances:Map<string,number|null>}>} */
const pending = new Map();

/** @param {ColonySnapshot} colony @param {BotMemory} memory @param {RemoteOperation[]} ops */
function survey(colony, memory, ops) {
  const anchor = colony.room.storage?.my ? colony.room.storage : colony.spawns[0];
  if (!anchor) return;
  const home = colony.room.name;
  const key = anchor.id;
  let cache = pending.get(key);
  if (!cache || Game.time-cache.tick>=config.intervals.surveyPaths) {
    cache = {tick:Game.time, distances:new Map()};
    pending.set(key,cache);
  }
  const localLoad = colony.workers.reduce((sum,c)=>sum+c.body.length*CREEP_SPAWN_TIME/(CREEP_LIFE_TIME-50),0);
  const existingLoad = ops.filter(op=>!op.retiring).reduce((sum,op)=>sum+economics.remoteSpawnLoad(op),localLoad);
  /** @type {RemoteCandidate[]} */ const ranking = [];
  /** @type {string[]} */ const resurvey = [];
  /** @type {Map<string,RemoteOperation>} */ const proposals = new Map();
  for (const room of Object.values(Game.map.describeExits(home) || {}).sort()) {
    if (!territory.contains(room,memory.block)) continue;
    const owner = sponsor(memory,room);
    if (owner && owner !== home) continue;
    const info = memory.intel[room];
    if (!info || Game.time-info.lastSeen>500 || !info.sources?.length) {
      resurvey.push(room);
      continue;
    }
    if (info.kind !== 'controller' || !intel.safe(info,colony.controller.owner?.username || '')) continue;
    for (const source of info.sources) {
      if (ops.some(op=>op.room===room && op.sourceId===source.id)) continue;
      /** @type {RemoteCandidate} */
      const result = {room,sourceId:source.id,travel:null,reason:'NO_MINING_SPACE'};
      ranking.push(result);
      const retry=memory.colonies[home]?.expansion?.investmentRetry;
      if(retry?.sourceId===source.id && retry.after>Game.time){result.reason='STARTUP_STALLED';continue;}
      if(memory.claimMission?.target===room){result.reason='CLAIM_COMMITTED';continue;}
      if (!source.slots.length) continue;
      const routeKey = source.id + JSON.stringify(source.slots);
      let travel = cache.distances.get(routeKey);
      if (travel === undefined) {
        if (!runtime.optionalWorkAllowed()) return;
        travel = movement.distance(anchor.pos,new RoomPosition(source.x,source.y,room),source.slots);
        cache.distances.set(routeKey,travel);
      }
      result.travel = travel;
      if (travel===null || travel>config.maxRemoteTravel) {
        result.reason='NO_ECONOMIC_ROUTE';
        continue;
      }
      const reserve = colony.room.energyCapacityAvailable>=1300;
      const grossIncome = income(source,reserve);
      const carry = Math.ceil((2*travel+10)*grossIncome/CARRY_CAPACITY);
      /** @type {RemoteOperation} */
      const op = {room,sourceId:source.id,travel,carry,grossIncome,reserve,
        checked:Game.time,delivered:0,spawnEnergy:0,reason:'ACTIVE'};
      const investment=require('economy.investment');
      const shared=investment.reservationOwner(memory.colonies[home],op,memory)!==op.sourceId;
      op.reservationShare=shared ? 0 : 1;
      result.costs = economics.costBreakdown(op);
      result.grossIncome = grossIncome;
      result.netIncome = op.netIncome = economics.remoteNet(op);
      let constraint;
      if(colony.room.storage?.my && memory.colonies[home]?.budget){
        const quote=investment.quote(colony.room,memory.colonies[home],memory,op,shared);
        constraint=quote.constraint;result.netIncome=op.netIncome=quote.net;result.startupCost=quote.cost;result.payback=quote.net>0 ? quote.payback : null;
      }
      result.spawnLoad = existingLoad + economics.remoteSpawnLoad(op);
      if(constraint)result.reason=constraint;
      else if (result.netIncome<config.minimumRemoteNet) result.reason='UNPROFITABLE_REMOTE';
      else if (result.spawnLoad>colony.spawns.length*config.maxSpawnUtilization) result.reason='SPAWN_CAPACITY';
      else {
        result.reason='ELIGIBLE';
        proposals.set(source.id,op);
      }
    }
  }
  pending.delete(key);
  ranking.sort((a,b)=>Number(b.reason==='ELIGIBLE')-Number(a.reason==='ELIGIBLE') ||
    (b.netIncome ?? -Infinity)-(a.netIncome ?? -Infinity) || a.room.localeCompare(b.room) || a.sourceId.localeCompare(b.sourceId));
  const held=memory.colonies[home]?.investment?.sourceId;
  const best = ranking.find(r=>r.sourceId===held && r.reason==='ELIGIBLE') || ranking[0];
  return {ranking,resurvey,best,operation:best && proposals.get(best.sourceId)};
}
/** @param {string} storage */ function invalidate(storage){pending.delete(storage);}
module.exports = {invalidate,operations,sponsor,income,survey};
