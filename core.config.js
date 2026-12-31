'use strict';

/** Server-independent tuning. Home and territory are discovered once and stored in memory. */
module.exports = Object.freeze({
  // CPU units per tick. The soft target never exceeds the shard allocation.
  baseCpu: 20,
  cpuPerRoom: 10,
  emergencyCpu: 5,
  pressure: Object.freeze({
    smoothing: 0.15, reserveDecay: 0.9, reserveFloor: 1, earlyFloor: 4,
    visualCutoff: 0.95, visualResume: 0.85, bucketCutoff: 4000, bucketResume: 6000,
    visualBatch: 16,
  }),
  overdueCpu: 5,
  maxDeferral: 25, // ticks before the oldest waiting job can borrow CPU
  profileLimit: 100,
  actorLimit: 24,
  failureKeyLimit: 160,
  highwaySightings: 16,
  npcStructures: 32, // per structure type in one NPC observation
  movementOps: Object.freeze({local:1500, detour:4000, work:10000, travel:20000}),
  transportHops: 6, // maximum crossings per recurring freight leg
  movementCacheSize: 256, // entries per path or route cache
  cpuSampleWindow: 100,
  cpuWindowTicks: 1500,
  cpuWindowCount: 12,
  cpuPartialCount: 4,
  pixelCpuFraction: 0.30,
  minimumBucket: 1000,
  optionalCpuFraction: 0.7,
  // Processing periods in game ticks. Deadlines, safety cutoffs, freshness
  // and economic measurement horizons are independent of this table.
  intervals: Object.freeze({
    assignmentStall: 15, assignmentRetry: 1, buildProof: 5, guardRetry: 5, guardRetryMax: 20,
    assessment: 10, recovery: 100, workforce: 10, profitability: 100,
    regional: 100, market: 100, ranking: 250, claimRetry: 25, childIncome: 300,
    planning: 25, envelopeRetry: 100, passage: 10, wallSurvey: 100, wallProposal: 25,
    remoteSurvey: 25, investment: 25, relief: 25, remoteRoute: 100,
    demandRoute: 100, miningGeometry: 100, stationGeometry: 100,
    observerRotate: 5, observerRetry: 25, highwayFresh: 500,
    frontierBurst: 3, perimeterSurvey: 3000, scoutHop: 35,
    geography: 500, geographySpread: 121,
    survey: 25, scoutReverse: 50, scoutStall: 12, scoutProgress: 65, claimSurvey: 500, roomRoute: 15, tilePath: 5, trafficRetry: 4, surveyPaths: 151,
    keeperWarning: 15,
    transportSlack: 5, transportEvidence: 500, transportRetry: 25,
    scoutMissing: 125, scoutDamage: 250, scoutTower: 500, scoutEvidence: 1500,
    signApproach: 50, crewSample: 11, report: 100, alert: 100,
  }),
  guardLocalAfterFailures: 3,
  maxWorkerUnits: 3,
  downgradeUrgency: 3000,
  storageWorkerRefillTicks: 15,
  storageWorkerBufferTicks: 30,
  linkRefillLow: 400,
  linkRefillTarget: 800,
  defense: Object.freeze({
    energyPerTick: 100, maxSpawns: 2, reserveTicks: 25, usefulTicks: 50, stagingRange: 5, focusTolerance: 2,
    recoveryShots: 10, refillShots: 50, emergencyShots: 20, reliefCarriers: 2,
    routeTicks: 10, stallTicks: 5, blockedRetry: 3, cacheSize: 128, maxSponsors: 6,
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
  reliefMinimumLife: 120, // remaining ticks needed to start a ground load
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
