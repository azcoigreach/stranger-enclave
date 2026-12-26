'use strict';

/** Server-independent tuning. Home and territory are discovered once and stored in memory. */
module.exports = Object.freeze({
  // CPU units per tick. The soft target never exceeds the shard allocation.
  baseCpu: 20,
  cpuPerRoom: 10,
  emergencyCpu: 5,
  overdueCpu: 5,
  maxDeferral: 25, // ticks before the oldest waiting job can borrow CPU
  profileLimit: 100,
  cpuSampleWindow: 100,
  pixelCpuFraction: 0.30,
  minimumBucket: 1000,
  optionalCpuFraction: 0.7,
  // Processing periods in game ticks. Deadlines, safety cutoffs, freshness
  // and economic measurement horizons are independent of this table.
  intervals: Object.freeze({
    assessment: 10, recovery: 100, workforce: 10, profitability: 100,
    regional: 100, market: 100, ranking: 250, claimRetry: 25, childIncome: 300,
    planning: 25, passage: 10, wallSurvey: 100, wallProposal: 25,
    remoteSurvey: 25, investment: 25, relief: 25, remoteRoute: 100,
    demandRoute: 100, miningGeometry: 100, stationGeometry: 100,
    survey: 25, claimSurvey: 500, roomRoute: 15, surveyPaths: 151,
    signApproach: 50, crewSample: 11, report: 100, alert: 100,
  }),
  maxWorkerUnits: 3,
  downgradeUrgency: 3000,
  storageWorkerRefillTicks: 15,
  storageWorkerBufferTicks: 30,
  linkRefillLow: 400,
  linkRefillTarget: 800,
  defense: Object.freeze({
    energyPerTick: 100, maxSpawns: 2, reserveTicks: 25, usefulTicks: 50, stagingRange: 5, focusTolerance: 2,
    recoveryShots: 10, refillShots: 50, emergencyShots: 20, reliefCarriers: 2,
    routeTicks: 10, blockedRetry: 3, cacheSize: 128, maxSponsors: 6,
  }),
  defenseMinimumLevel: 4,
  buildingWallClearance: 3,
  buildingExitClearance: 5,
  defenseEmergencyHits: 5000,
  defenseHits: [0, 0, 0, 0, 100000, 1000000, 5000000, 20000000, 300000000],
  defenseTiers: [5000,25000,100000,250000,500000,1000000,2000000,5000000,10000000,20000000,50000000,100000000,200000000,300000000],
  defenseReserveFloor: [0,0,0,0,20000,50000,100000,150000,200000],
  defenseReserveTarget: [0,0,0,0,75000,150000,250000,350000,500000],
  engineerWorkByLevel: [0,0,0,0,5,15,25,40,60],
  marketDeliveredCeiling: 120.75,
  marketCreditFloor: 1000000,
  marketMinimumBatch: 250,
  marketBatch: 5000,
  minimumRemoteNet: 2,
  minePaybackLifetimes: 2,
  maxRemoteTravel: 200,
  maxSpawnUtilization: 0.8,
  reserveFloor: 10000,
  reserveTarget: 50000,
  reserveRecoveryTicks: 5000,
  reserveRecoveryMaxTicks: 30000,
  reserveRecoveryShare: 1, // Maximum share of settled surplus committed to reserve recovery.
  fortificationHorizon: 3000,
  maxEngineerWork: 10,
  // Advisory growth hypotheses. Index by RCL (index zero is unused).
  growthRemoteObjectives: Object.freeze([0,0,0,1,2,3,4,5,6]),
  reservedSourceNet: 6,
  maxRemoteRooms: 4,
  remoteResizeInterval: 1000,
  reservationLeadTicks: 1000,
});
