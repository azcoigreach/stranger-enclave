'use strict';
// Attribute resolved transfers, including actors that expired after issuing the intent.
function countTransfers(room) {
  const ledger = Memory.storageTest || (Memory.storageTest = {
    deposits:0, withdrawals:0, distributorToSpawn:0, distributorToExtensions:0, distributorToHub:0, distributorToWorkers:0, fullNetworkTicks:0, roles:{},
  });
  if (room.energyAvailable === room.energyCapacityAvailable) ledger.fullNetworkTicks++;
  const bank = room.storage.id;
  for (const e of room.getEventLog()) {
    if (e.event !== EVENT_TRANSFER || e.data.resourceType !== RESOURCE_ENERGY) continue;
    const target = e.data.targetId, amount = e.data.amount;
    if (target === bank && ledger.roles[e.objectId] === 'hauler') ledger.deposits += amount;
    if (e.objectId === bank && ledger.roles[target] === 'distributor') ledger.withdrawals += amount;
    if (ledger.roles[e.objectId] === 'distributor') {
      const recipient = Game.getObjectById(target);
      const type = recipient?.structureType;
      if (type === STRUCTURE_LINK && recipient.pos.inRangeTo(room.storage,2)) ledger.distributorToHub += amount;
      if (ledger.roles[target] === 'bootstrap') ledger.distributorToWorkers += amount;
      if (type === STRUCTURE_SPAWN) ledger.distributorToSpawn += amount;
      if (type === STRUCTURE_EXTENSION) ledger.distributorToExtensions += amount;
    }
  }
  ledger.roles = Object.fromEntries(room.find(FIND_MY_CREEPS).map(c => [c.id, c.memory.role]));
  return {stored:room.storage.store.energy, deposits:ledger.deposits, withdrawals:ledger.withdrawals,
    distributorToSpawn:ledger.distributorToSpawn, distributorToExtensions:ledger.distributorToExtensions,
    distributorToHub:ledger.distributorToHub, distributorToWorkers:ledger.distributorToWorkers,
    fullNetworkTicks:ledger.fullNetworkTicks};
}

module.exports.loop = function () {
  const room = Object.values(Game.rooms).find(r => r.controller && r.controller.my);
  if (!Memory.seeded) {
    const sources = room.find(FIND_SOURCES).sort((a, b) => a.pos.x - b.pos.x);
    for (const creep of Object.values(Game.creeps)) {
      const match = /^(?:haul|miner)([01])/.exec(creep.name);
      if (match) creep.memory.sourceId = sources[Number(match[1])].id;
    }
    Memory.seeded = true;
  }
  require('bot').loop();
  if ('SCENARIO_VARIANT' === 'defense-start' && !Memory.perimeterSeeded) {
    const record = Memory.enclave.colonies[room.name];
    record.perimeter = {version:2,status:'PLANNED',plannedAt:Game.time,inside:[],tiles:[
      {type:STRUCTURE_RAMPART,x:20,y:18},{type:STRUCTURE_WALL,x:21,y:18}],cutSize:2,gates:1};
    Memory.perimeterSeeded = true;
  }
  const storageFlow = ['storage-hauler','reserve-recovery','claim-ready'].includes('SCENARIO_VARIANT') ? countTransfers(room) : undefined;
  if (Game.time % 25 !== 0) return;
  const owned = room.find(FIND_MY_STRUCTURES);
  const towers = owned.filter(s => s.structureType === STRUCTURE_TOWER);
  console.log('OBS ' + JSON.stringify({t:Game.time, progress:room.controller.progress,
    capacity:room.energyCapacityAvailable, extensions:owned.filter(s => s.structureType === STRUCTURE_EXTENSION).length,
    storage:!!room.storage, towers:towers.map(s => s.store.energy),
    sites:room.find(FIND_MY_CONSTRUCTION_SITES).map(s => [s.structureType, s.progress]),
    dropped:room.find(FIND_DROPPED_RESOURCES).reduce((n, r) => n + r.amount, 0),
    remotes: Memory.enclave.colonies[room.name].expansion?.remotes?.map(op => ({room:op.room, delivered:op.delivered, reason:op.reason})),
    claim: Memory.enclave.claimMission && {phase:Memory.enclave.claimMission.phase, target:Memory.enclave.claimMission.target,
      child:Memory.enclave.claimMission.child?.reason, owned:Game.rooms[Memory.enclave.claimMission.target]?.controller?.my},
    defenses:'SCENARIO_VARIANT' === 'defense-start' ? room.find(FIND_STRUCTURES)
      .filter(s => [STRUCTURE_WALL,STRUCTURE_RAMPART].includes(s.structureType)).map(s=>[s.structureType,s.pos.x,s.pos.y,s.hits]) : undefined,
    stored:room.storage?.store.energy, storageFlow, alerts:Memory.enclave.alerts}));
};
