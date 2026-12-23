interface ObservedFlows {
  localHarvest:number; purchased:number; sold:number; purchaseCredits:number; saleCredits:number;
  bidListingCredits:number; terminalIn:number; terminalOut:number; groundIn:number; groundOut:number;
  externalIn:number; externalOut:number; transferFees:number; marketFees:number;
  spawnEnergy:number; upgradeEnergy:number; buildEnergy:number; repairEnergy:number; towerEnergy:number; linkLoss:number;
}
interface ObservedRoute {
  room:string; delivered:number; crewEnergy:number; reservationEnergy:number; spawnTicks:number; sampledCrewCpu:number;
  lastActive?:number;
}
interface ObservedRoom {
  flows:ObservedFlows; localSources:Record<string,number>; routes:Record<string,ObservedRoute>; ticks:number; cpuSamples:number;
  lastSeen:number; level:number; storageDelta:number; storageIntervals:number; stockAboveTarget:number|null;
}
interface ObservationGroup {
  ticks:number; cpu:number; peak:number; overLimit:number; busy:number; spawnCapacity:number;
  bucketChange:number; bucketIntervals:number;
}
interface ObservationWindow {
  version:string; from:number; to:number; ticks:number; rooms:Record<string,ObservedRoom>; storageIntervals:number;
  bucketStart:number; bucketEnd:number; bucketMin:number; ordinary:ObservationGroup; regional:ObservationGroup;
}
type ObservationActor = 1 | {role:string; home:string; target?:string; source?:string};
type ObservedStructures = Record<string, typeof STRUCTURE_TOWER | typeof STRUCTURE_LINK>;
interface EconomyObservation {
  structures?:ObservedStructures;
  current:ObservationWindow; previous?:ObservationWindow;
  actors:Record<string,ObservationActor>; spawning:Record<string,string>; storage:Record<string,number>;
  listingFees:Record<string,number>; lastRegional:boolean;
}
interface BotMemory { observation?:EconomyObservation }
