'use strict';

const {operations} = require('operations.ranking');
const {importTarget} = require('economy.growth');
const version = require('version');
const SAMPLE_INTERVAL = require('core.config').intervals.crewSample;
const WINDOW = 1500;
// Keep the completed tick's reservation map available to read-only console queries.
/** @type {{tick:number, map:ReadonlyMap<string,number>}|undefined} */
let deliveries;
function currentReservations() {
  return deliveries?.tick===Game.time ? deliveries.map : undefined;
}

function flows() {
  return {localHarvest:0, purchased:0, sold:0, purchaseCredits:0, saleCredits:0, bidListingCredits:0,
    terminalIn:0, terminalOut:0, groundIn:0, groundOut:0, externalIn:0, externalOut:0,
    transferFees:0, marketFees:0, spawnEnergy:0, upgradeEnergy:0, buildEnergy:0,
    repairEnergy:0, towerEnergy:0, linkLoss:0};
}
function group() {
  return {ticks:0, cpu:0, peak:0, overLimit:0, busy:0, spawnCapacity:0, bucketChange:0, bucketIntervals:0};
}
/** @returns {ObservationWindow} */
function window() {
  const bucket = Game.cpu.bucket;
  return {version, from:Game.time, to:Game.time, ticks:0, rooms:{}, storageIntervals:0,
    bucketStart:bucket, bucketEnd:bucket, bucketMin:bucket, ordinary:group(), regional:group()};
}
/** @param {ObservedRoom} room @param {string} id @param {string} target */
function route(room, id, target) {
  return room.routes[id] ||= {room:target, delivered:0, crewEnergy:0, reservationEnergy:0, spawnTicks:0, sampledCrewCpu:0};
}

/** One tick of identities preserves attribution across deaths, role changes and VM resets.
 * @returns {Record<string,ObservationActor>} */
function actors() {
  /** @type {Record<string,ObservationActor>} */ const roster = {};
  for (const c of Object.values(Game.creeps)) {
    if (!c.room.controller?.my) continue;
    const {role, home, sourceId, targetRoom, recoveryHub} = c.memory;
    // Attribute a settled load to the receiving bank even if the creep
    // dies or is reassigned before the event becomes available.
    const bank=recoveryHub===c.room.name?recoveryHub:undefined;
    roster[c.id] = role && home && ['remoteHauler','supply','reliefCarrier'].includes(role)
      ? {role, home:role==='remoteHauler'&&bank?bank:home, source:sourceId,
          target:role==='supply'&&bank?bank:targetRoom} : 1;
  }
  return roster;
}

/** @param {ColonySnapshot} colony @param {ObservedRoom} row @param {ObservationWindow} w
 * @param {Record<string,ObservationActor>} roster @param {ObservedStructures} structures */
function events(colony, row, w, roster, structures) {
  const f = row.flows, sources = new Set(colony.sources.map(s => String(s.id)));
  for (const id of sources) row.localSources[id] ??= 0;
  for (const e of colony.room.getEventLog()) {
    const actor = roster[e.objectId];
    if (structures[e.objectId] === STRUCTURE_TOWER) {
      if (e.event === EVENT_REPAIR || e.event === EVENT_ATTACK || e.event === EVENT_HEAL) f.towerEnergy += TOWER_ENERGY_COST;
    } else if (structures[e.objectId] === STRUCTURE_LINK && e.event === EVENT_TRANSFER) {
      f.linkLoss += Math.ceil(e.data.amount * LINK_LOSS_RATIO);
    } else if (actor) {
      switch (e.event) {
        case EVENT_HARVEST:
          if (sources.has(e.data.targetId)) {
            row.localSources[e.data.targetId] += e.data.amount;
            f.localHarvest += e.data.amount;
          }
          break;
        case EVENT_UPGRADE_CONTROLLER: f.upgradeEnergy += e.data.energySpent; break;
        case EVENT_BUILD: f.buildEnergy += e.data.amount; break;
        case EVENT_REPAIR: f.repairEnergy += e.data.energySpent; break;
        case EVENT_TRANSFER:
          if (actor === 1 || e.data.resourceType !== RESOURCE_ENERGY) break;
          if (actor.role === 'remoteHauler' && actor.home === colony.room.name && actor.source && actor.target) {
            route(row, actor.source, actor.target).delivered += e.data.amount;
          } else if (actor.role !== 'remoteHauler' && actor.target === colony.room.name && actor.home !== actor.target) {
            const origin = w.rooms[actor.home];
            if (origin?.lastSeen === Game.time) {
              origin.flows.groundOut += e.data.amount;
              f.groundIn += e.data.amount;
            } else f.externalIn += e.data.amount;
          }
          break;
      }
    }
  }
}

/** Book internal sends at both endpoints from one receipt, even if only one history retains it.
 * @param {ObservationWindow} w */
function transactions(w) {
  const internal = new Set();
  for (const incoming of [false, true]) {
    const list = incoming ? Game.market?.incomingTransactions : Game.market?.outgoingTransactions;
    for (const tx of list || []) {
      if (tx.time < Game.time - 1) break;
      if (tx.time !== Game.time - 1) continue;
      const row = w.rooms[incoming ? tx.to : tx.from];
      if (!row || row.lastSeen !== Game.time) continue;
      const f = row.flows;
      if (tx.order) {
        f[incoming ? 'purchaseCredits' : 'saleCredits'] += tx.amount * tx.order.price;
        if (tx.resourceType === RESOURCE_ENERGY) f[incoming ? 'purchased' : 'sold'] += tx.amount;
        if (tx.order.type === (incoming ? 'sell' : 'buy'))
          f.marketFees += Game.market.calcTransactionCost(tx.amount, tx.from, tx.to);
      } else {
        const peer = w.rooms[incoming ? tx.from : tx.to];
        if (peer?.lastSeen === Game.time) {
          if (internal.has(tx.transactionId)) continue;
          internal.add(tx.transactionId);
          const origin = w.rooms[tx.from], dest = w.rooms[tx.to];
          if (tx.resourceType === RESOURCE_ENERGY) {
            origin.flows.terminalOut += tx.amount;
            dest.flows.terminalIn += tx.amount;
          }
          origin.flows.transferFees += Game.market.calcTransactionCost(tx.amount, tx.from, tx.to);
        } else {
          if (tx.resourceType === RESOURCE_ENERGY) f[incoming ? 'externalIn' : 'externalOut'] += tx.amount;
          if (!incoming) f.transferFees += Game.market.calcTransactionCost(tx.amount, tx.from, tx.to);
        }
      }
    }
  }
}

/** Charge a body once when it first appears at the spawn. Split observed busy ticks and
 * a shared reserver's purchase over eligible sources in its target room.
 * @param {Creep} c @param {ObservedRoom} row @param {RemoteOperation[]} ops @param {boolean} newBody */
function spawnCost(c, row, ops, newBody) {
  const cost = newBody ? c.body.reduce((n,b) => n + BODYPART_COST[b.type], 0) : 0;
  row.flows.spawnEnergy += cost;
  const {role, sourceId, targetRoom} = c.memory;
  if (!targetRoom || !sourceId) return;
  if (role === 'reserver') {
    const peers = ops.filter(op => op.room === targetRoom && op.reserve !== false && !op.retiring && op.reason === 'ACTIVE');
    const ids = peers.length ? peers.map(op => op.sourceId) : [sourceId];
    for (const id of ids) {
      const r = route(row, id, targetRoom);
      r.reservationEnergy += cost / ids.length;
      r.spawnTicks += 1 / ids.length;
    }
  } else if (role === 'remoteMiner' || role === 'remoteHauler') {
    const r = route(row, sourceId, targetRoom);
    r.crewEnergy += cost;
    r.spawnTicks++;
  }
}

/** Observe after intents and optional work. Persist only two windows and one tick of identities.
 * @param {ColonySnapshot[]} colonies @param {BotMemory} memory @param {boolean} regional
 * @param {Record<string,Record<string,number>>} crewCpu @param {ReadonlyMap<string,number>} [reservations] */
function record(colonies, memory, regional, crewCpu, reservations) {
  if (reservations) deliveries={tick:Game.time,map:reservations};
  const old = memory.observation;
  if (old?.current.version === version && old.current.to === Game.time) return;
  const contiguous = old?.current.version === version && old.current.to === Game.time - 1;
  const state = memory.observation = contiguous && old ? old :
    {current:window(), actors:{}, storage:{}, spawning:{}, listingFees:{}, lastRegional:false};
  const bucket = Game.cpu.bucket;
  if (contiguous) {
    // A bucket reading reflects the preceding tick, including across a window boundary.
    const prior = state.current[state.lastRegional ? 'regional' : 'ordinary'];
    prior.bucketChange += bucket - state.current.bucketEnd;
    prior.bucketIntervals++;
    state.current.bucketEnd = bucket;
    state.current.bucketMin = Math.min(state.current.bucketMin, bucket);
    if ((Game.time - 1) % WINDOW === 0) {
      state.previous = state.current;
      state.current = window();
    }
  }
  const w = state.current, stats = w[regional ? 'regional' : 'ordinary'];
  w.to = Game.time; w.ticks++;
  const sampled = Game.time % SAMPLE_INTERVAL === 0;
  const roster = actors();
  /** @type {Record<string,string>} */ const births = {};
  /** @type {Record<string,number>} */ const banks = {};
  /** @type {ObservedStructures} */ const structures = {};
  let comparable = false;
  for (const colony of colonies) {
    const {room} = colony;
    for (const s of colony.structures) {
      if ((s.structureType === STRUCTURE_TOWER || s.structureType === STRUCTURE_LINK) && s.my)
        structures[s.id] = s.structureType;
    }
    const row = w.rooms[room.name] ||= {flows:flows(), localSources:{}, routes:{}, ticks:0, lastSeen:0, level:0,
      cpuSamples:0, storageIntervals:0, storageDelta:0, stockAboveTarget:null};
    row.ticks++; row.lastSeen = Game.time; row.level = room.controller?.level || 0;
    if (sampled) row.cpuSamples++;
  }
  for (const c of colonies) {
    const name = c.room.name, row = w.rooms[name], rec = memory.colonies[name];
    events(c, row, w, contiguous ? state.actors : roster, state.structures ?? structures);
    const ops = operations(rec);
    for (const op of ops) {
      const r = route(row, op.sourceId, op.room);
      if (op.reason === 'ACTIVE' && !op.retiring) r.lastActive = Game.time;
    }
    for (const [id,cpu] of Object.entries(crewCpu[name] || {})) {
      if (row.routes[id]) row.routes[id].sampledCrewCpu += cpu;
    }
    stats.spawnCapacity += c.spawns.length;
    for (const s of c.spawns) {
      const birth = s.spawning;
      if (!birth) continue;
      stats.busy++;
      const newBody = state.spawning[s.name] !== birth.name && (contiguous || birth.remainingTime >= birth.needTime - 1);
      const creep = Game.creeps[birth.name];
      if (creep?.body?.length) {
        spawnCost(creep, row, ops, newBody);
        births[s.name] = birth.name;
      } else if (!newBody) {
        // Preserve a previously accounted or pre-install body during a visibility gap.
        births[s.name] = birth.name;
      }
    }
    const listing = rec.tradeFlows?.listingFees || 0;
    if (state.listingFees[name] !== undefined) row.flows.bidListingCredits += Math.max(0, listing-state.listingFees[name]);
    state.listingFees[name] = listing;
    const bank = c.room.storage?.store.energy;
    row.stockAboveTarget = bank !== undefined && rec.budget && rec.growth
      ? Math.max(0, bank + (c.room.terminal?.store.energy || 0) - importTarget(rec)) : null;
    if (bank !== undefined) {
      banks[name] = bank;
      if (state.storage[name] !== undefined) {
        row.storageDelta += bank - state.storage[name];
        row.storageIntervals++; comparable = true;
      }
    }
  }
  if (comparable) w.storageIntervals++;
  transactions(w);
  state.structures = structures;
  state.actors = roster; state.spawning = births; state.storage = banks; state.lastRegional = regional;
  const cpu = Game.cpu.getUsed();
  stats.ticks++; stats.cpu += cpu; stats.peak = Math.max(stats.peak, cpu);
  if (cpu > Game.cpu.limit) stats.overLimit++;
}

function totals() {
  return {...flows(), remoteDelivered:0, crewEnergy:0, reservationEnergy:0, remoteSpawnTicks:0,
    estimatedCrewCpu:0, activeRoutes:0, productiveRoutes:0, storageDelta:0};
}
/** @param {ReturnType<typeof totals>} t @param {number} ticks @param {number} intervals @param {boolean} sampled */
function summarize(t, ticks, intervals, sampled) {
  const production = t.localHarvest + t.remoteDelivered;
  const spending = t.spawnEnergy + t.upgradeEnergy + t.buildEnergy + t.repairEnergy + t.towerEnergy +
    t.linkLoss + t.transferFees + t.marketFees;
  const surplus = production - spending + t.terminalIn + t.groundIn - t.terminalOut - t.groundOut +
    t.purchased - t.sold + t.externalIn - t.externalOut;
  return {...t, production, spending, surplus, surplusPerTick:surplus/ticks,
    remoteNetPerTick:(t.remoteDelivered-t.crewEnergy-t.reservationEnergy)/ticks,
    spawnTicksPer1000:t.remoteDelivered ? 1000*t.remoteSpawnTicks/t.remoteDelivered : null,
    crewCpuPer1000:t.remoteDelivered && sampled ? 1000*t.estimatedCrewCpu/t.remoteDelivered : null,
    storageChangePerTick:intervals ? t.storageDelta/intervals : null};
}
/** @param {ObservationGroup} g */
function performance(g) {
  return {ticks:g.ticks, averageCpu:g.ticks ? g.cpu/g.ticks : null, peakCpu:g.ticks ? g.peak : null,
    ticksOverLimit:g.overLimit, busySpawnTicks:g.busy, availableSpawnTicks:g.spawnCapacity,
    busySpawnFraction:g.spawnCapacity ? g.busy/g.spawnCapacity : null,
    bucketChange:g.bucketIntervals ? g.bucketChange : null, bucketIntervals:g.bucketIntervals};
}

/** @param {ObservedRoom} row @param {number} end */
function roomSummary(row, end) {
  const t = {...totals(), ...row.flows, storageDelta:row.storageDelta};
  const routes = Object.fromEntries(Object.entries(row.routes).map(([id,r]) => {
    const active = r.lastActive === end, net = r.delivered-r.crewEnergy-r.reservationEnergy;
    const estimate = row.cpuSamples ? r.sampledCrewCpu*row.ticks/row.cpuSamples : null;
    t.remoteDelivered += r.delivered; t.crewEnergy += r.crewEnergy; t.reservationEnergy += r.reservationEnergy;
    t.remoteSpawnTicks += r.spawnTicks; t.estimatedCrewCpu += estimate || 0;
    if (active) t.activeRoutes++;
    if (r.delivered) t.productiveRoutes++;
    return [id, {...r, active, productive:r.delivered>0, netEnergyPerTick:net/row.ticks,
      spawnTicksPer1000:r.delivered ? 1000*r.spawnTicks/r.delivered : null,
      crewCpuPer1000:r.delivered && estimate !== null ? 1000*estimate/r.delivered : null}];
  }));
  return {totals:t, summary:{...summarize(t,row.ticks,row.storageIntervals,row.cpuSamples>0), routes,
    localSources:row.localSources, level:row.level, ticks:row.ticks, lastSeen:row.lastSeen, cpuSamples:row.cpuSamples,
    stockAboveTarget:row.stockAboveTarget}};
}

/** @param {string} name */
function roomReport(name) {
  const w = Memory.enclave?.observation?.current;
  const row = w?.rooms[name];
  return row && w ? {from:w.from, to:w.to, ...roomSummary(row,w.to).summary} : null;
}

/** @param {boolean} [previous] */
function report(previous = false) {
  const w = Memory.enclave?.observation?.[previous ? 'previous' : 'current'];
  if (!w) return null;
  const block = totals();
  /** @type {Record<string,ReturnType<typeof roomSummary>['summary']>} */ const rooms = {};
  let stock = 0, stockRooms = 0, sampled = true;
  for (const [name,row] of Object.entries(w.rooms)) {
    const room = roomSummary(row,w.to);
    rooms[name] = room.summary;
    if (row.lastSeen === w.to && row.stockAboveTarget !== null) { stockRooms++; stock += row.stockAboveTarget; }
    if (!row.cpuSamples && Object.keys(row.routes).length) sampled = false;
    for (const key of /** @type {(keyof typeof block)[]} */ (Object.keys(block))) block[key] += room.totals[key];
  }
  return {version:w.version, from:w.from, to:w.to, ticks:w.ticks, rooms,
    block:{...summarize(block,w.ticks,w.storageIntervals,sampled), stockAboveTarget:stockRooms ? stock : null, stockRooms},
    performance:{ordinary:performance(w.ordinary), regional:performance(w.regional),
      bucketStart:w.bucketStart, bucketEnd:w.bucketEnd, bucketMin:w.bucketMin}};
}
module.exports = {currentReservations,record, report, roomReport, SAMPLE_INTERVAL};
