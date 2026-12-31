interface BlockBounds { minX: number; maxX: number; minY: number; maxY: number }
interface BuildingPosition { type: BuildableStructureConstant; x: number; y: number }
interface SignTarget { key:string; since:number; tick:number }
type ReserveRates = NonNullable<ReturnType<typeof import('../economy.funding').observe>>;
interface MineInvestment {
  room:string; sourceId:Id<Source>; cost:number;reservation:number;advanced:number; remaining:number; net:number; payback:number|null; checked:number;
  decision:string; available:number; gap:number; eta:number|null;
}
interface ColonyRecord {
  spawnRefill?:{amount:number;pool:number;tick:number;bank:Id<StructureStorage>};
  pendingRemote?:{name:string;role:string;room:string;sourceId:Id<Source>;carry:number;until:number};
  investment?:MineInvestment; replacementReserve?:number; replacementProvisions?:Record<string,{remoteMiner:number;remoteHauler:number;reserver:number}>;
  recoverySample?:{tick:number; rates:ReserveRates|null};

  growth?:{local:number;remoteNet:number;spending:number;balance:number;extra:number;target:number;frontier:number;importNeed:number;exportable:number};
  feeSample?:{tick:number;total:number;rate:number;transfers?:number;netTransfers?:number};
  tradeFlows?:{energyIn:number;energyOut:number;transferFees:number;marketFees:number;creditsSpent:number;creditsEarned:number;listingFees?:number;groundIn:number;groundOut:number};
  groundActor?:{id:string;home:string;tick:number};
  forwardReserve?:number; forwardNeed?:number; forwardServed?:number; groundHub?:string;
  exportDemand?:number; unfundedDemand?:number; supplyHome?:string;
  supply?:{tick:number;since:number;waitSince:number;requested:number;inbound:number;funded:number;remaining:number;fee:number;unmet:number;reason:string};
  exportPlan?:{tick:number;available:number;committed:number;outstanding:number;frontier:boolean};
  incomeBridge?:{mission:string;amount:number;until?:number;coveredWindows?:number};
  signTarget?: SignTarget;
  perimeterMigration?: PerimeterMigration;
  perimeterProposal?: PerimeterPlan;
  envelopeRetry?: {at:number;reason:'ROOM_ENVELOPE_IMPOSSIBLE'|'ROOM_ENVELOPE_ACCESS_INVALID'};
  mature?: MaturePlan;
  controllerStations?: Array<{x:number;y:number}>;
  expansion?: { investmentRetry?:{sourceId:Id<Source>;after:number}; reason: string; remote?: RemoteOperation; remotes?: RemoteOperation[]; scoutRetry?: number; capacityReason?: string; capacityChanged?: number; candidate?: RemoteCandidate; ranking?: RemoteCandidate[]; surveyedAt?: number; resurvey?: string[] };
  perimeter?: PerimeterPlan;
  links?: LinkPlan;
  independence?:{importNeedPerTick?:number;tick:number;replacement:string;cost:number;harvested:number;hauled:number;sponsorEnergy:number;sponsorFloor:number;controllerTicks:number;imports:number}; claimReserve?:number; budget?: ColonyBudget;
  layout?: { version: number; buildings: BuildingPosition[] };
  lastSeen: number;
  level: number;
  energy: number;
  capacity: number;
  workers: number;
  desired?: number;
  reason: string;
  spawnResult?: number;
  planning?: string;
  plannerCursor?: number;
  plannerSearchKey?: string;
  routeOrigins?:string;
  routes?: Record<string, { tick: number; next?:number; roundTrip: number; minerTravel: number; haulTravel?: number; reachable: boolean }>;
  upgradePlan?:{to:number;level:number;base:number;remote:number;imports:number;used:number;exports:number;upkeep:number;extra:number;supported:number};
  staffing?: { localWorkerWork?:number; minerWork: number; haulCarry: number; workerWork: number; requiredMinerWork: number; requiredHaulCarry: number; requiredWorkerWork: number };
  economy?: EconomyMetrics;
  miningSources?: Record<string, {slots:number; assigned:number; waiting:number;
    positions:Array<{x:number;y:number}>; state:string; pickup:boolean;
    tick:number; work:number; haulers:number; blockedTicks:number; harvested:number;
    stations:Array<{name:string;x:number;y:number;occupant?:string;blocked:number;action:string}>}>;
}
interface MiningAssignment { next?:PathStep; source: Source; pos: {x:number; y:number} }
interface SourceDemand { haulTravel?:number; slots: number; id: Id<Source>; work: number; carry: number; travel: number; reachable: boolean; income: number }
interface EconomyDemand { localWorkerWork?:number; workerSlots?:number; specialized: boolean; sources: SourceDemand[]; workerWork: number; income: number }
interface SpawnRequest { eta?:number; industryDraw?:number; defenseRoom?:string; sponsor?:string; role: string; targetRoom?: string; sourceId?: Id<Source>; body: BodyPartConstant[]; priority: number; reason: string }
interface EconomyWindow { ticks: number; harvested: number; upgradeEnergy: number; workSpent?:number; towerRefill?:number; busyTicks?:number; spawnTicks?:number; bySource: Record<string, number> }
interface EconomyMetrics extends EconomyWindow {
  lastTick: number;
  lastWindow?: EconomyWindow;
  actors: string[];
  sources: Record<string, { energy: number; capacity: number; regen: number; requiredPerTick: number; unusedLastCycle?: number }>;
}
interface IntelSource { id: Id<Source>; x: number; y: number; capacity: number; slots: {x:number; y:number}[] }
interface IntelRecord {
  hostiles?:CombatProfile[];
  claimSurvey?:{tick:number;site?:{x:number;y:number;space:number;travel:number;perimeter:number}}; lastSeen: number; kind: string; owner?: string; reservation?: string;
  reservationUntil?: number; controller?: {x:number; y:number}; sources?: IntelSource[];
  exits?: string[]; mineral?: string; hostileParts?: Record<string,number>; unsafeUntil?: number; npc?: boolean;
}
interface RemoteCandidate {
  startupCost?:number; payback?:number|null;
  room: string; sourceId: Id<Source>; travel: number|null; reason: string;
  grossIncome?: number; netIncome?: number; spawnLoad?: number;
  costs?: { mining:number; hauling:number; reservation:number; infrastructure:number; guard:number };
}
interface RemoteOperation {
  startupPaid?:boolean;
  signTarget?: SignTarget;
  room: string; sourceId: Id<Source>; reason: string; travel: number; carry: number;
  grossIncome?:number; reserve?:boolean; reservationShare?:number;
  lastProductive?:{tick:number;rate:number};
  activity?:{vision:number;harvest:number;loadedTravel:number;unloading:number};
  lastActivity?:RemoteOperation['activity'];
  backlogSince?:number; extraCarry?:number; retiring?: boolean; netIncome?: number; deliverySample?: {tick:number; from?:number; delivered:number; rate:number};
  routeValid?: boolean; incomeBlocked?:boolean; checked: number; delivered: number; spawnEnergy: number; actors?: string[]; measuredTick?: number;
}
interface AlertRecord { count: number; last: number; message: string }
interface ChildSupport {delivered:number;localBank:number;localHarvest:number;measured:number;lastProgress:number;sponsorEnergy?:number;reason?:string; miners?:string[];haulers?:string[];carriers?:string[];upkeep?:number;progress?:number;siteResult?:number;starter?:string;replacement?:string;replacementCost?:number;replacementBank?:number}
interface BotMemory {
  pixels?: {enabled: boolean | 'once'; generated?: number; lastGenerated?: number; refilledAt?: number; lowestBucket?: number; reason?: string};
  claimDecision?:{owned?:number;retryCondition?:string;home:string;target:string;reason:string;shortfall:number;retry:number;gcl:number};
  claimMission?:{id:string;home:string;target:string;phase:string;started:number;remaining:number;provisioned:number;spawnTicks:number;child?:ChildSupport;claimer?:string};
  mineralNeeds?:string[];
  claimRanking?:{tick:number;resurvey:string[];rooms:{name:string;status:string;energy:number;neighborhood:number;defense:number;mineral:number;displaced?:number;score:number}[]};
  defense?: {guardRequest?:SpawnRequest;tick:number;rooms:Record<string,DefenseIncident>};
  version: number;
  /** Required by schema 2; absent only in legacy schema 1 before migration. */
  home?: string;
  block: BlockBounds;
  colonies: { [name: string]: ColonyRecord };
  intel: { [name: string]: IntelRecord };
  alerts: { [key: string]: AlertRecord };
  samples: { tick: number; cpu: number; bucket: number }[];
  sequence: number;
}
interface Memory { enclave?: BotMemory }
interface CreepMemory { missionId?:string;
  defenseRoom?:string;
  evacuation?:{room:string;incident:string;fallback?:string;rallied?:boolean};
    feedingLink?: boolean;
    parkingSpot?: {x:number;y:number;roomName:string};
    inaccessible?: {id:string; tick:number};
    buildProof?: {id:Id<ConstructionSite>;tick:number};
    guardRetry?: {key:string;failures:number;next:number};
    moveGoal?: {x:number;y:number;roomName:string;range:number;tick:number};
  role?: string;
  targetRoom?: string;
  scoutSince?: number;
  travelBlocked?: Record<string,number>;
  scoutBlockedExits?: Record<string,number>;
  scoutBlocked?: Record<string,number>;
  home?: string;
  working?: boolean;
  sourceId?: Id<Source>;
  workTarget?: string;
  lastMove?: number;
  moveReason?: 'FATIGUE' | 'IN_RANGE' | 'WAIT_TRAFFIC' | 'WAIT_DANGER' | 'SEARCH_LIMIT' | 'YIELD_TRAFFIC' | 'YIELD_TRANSIT' | 'FOLLOW_ROUTE' | 'PATH_REJECTED' | 'NO_COMPLETE_ROUTE';
  yieldUntil?: number;
  miningSpot?: {x:number; y:number};
  task?: string;
  lastAction?: number;
  motion?: { previousX?:number;previousY?:number;recoverUntil?:number; x: number; y: number; tick: number; stuck: number };
}
interface LocalPickup {
  target: Resource | StructureContainer; key: string; amount: number; range: number;
}
interface ColonySnapshot {
  deliveryRequests?: {
    roster:Creep[]; pool:(StructureSpawn|StructureExtension)[]; towers:StructureTower[];
    consumers:Creep[]; need:Map<string,number>; rate:Map<string,number>; recovering:boolean;
  };
  towerTransfers?:Map<string,number>;
  bankCarrier?:Creep|null;
  construction?:{roster:Creep[];plan:{workers:Creep[];builders:Set<string>;urgent:boolean;focused:boolean;order:StructureConstant[]}};
  barriers?: {plan:PerimeterPlan;keys:Set<string>};
  linkPair?: {plan:ColonyRecord['links'];hub?:StructureLink;controller?:StructureLink};
  miningSlots?: Map<string, Array<{x:number,y:number}>>;
  pickups?: {reservations: Map<string,number>; planned: Set<string>; claims: Map<string,LocalPickup>};
  upgraders?: Creep[];
  miningPrepared?: boolean;
  mining?: Map<string, MiningAssignment>;
  demand?: EconomyDemand;
  room: Room;
  controller: StructureController;
  spawns: StructureSpawn[];
  structures: AnyStructure[];
  sources: Source[];
  sites: ConstructionSite[];
  workers: Creep[];
  hostiles: Creep[];
}
declare const global: {
  assignmentReport: typeof import('../core.assignments').report;
  defenseReport: typeof import('../reporting.console').defenseReport;
  cpuReport: typeof import('../core.cpu').report;
  scoutReport: typeof import('../reporting.survey').report;
  economyReport: (previous?: boolean) => object|null;
  approvePerimeter: (name:string, plannedAt:number)=>object;
  status: typeof import('../reporting.console').status;
  roomReport: typeof import('../reporting.console').roomReport;
  territoryReport: () => object;
  explain: (name: string) => object;
};

interface PerimeterPlan {
  routes?: Array<{x:number;y:number}>;
  legacyWalls?: Array<{x:number;y:number}>; version:number; status:string; plannedAt:number; tiles:BuildingPosition[]; inside:number[]; gates:number; cutSize:number }
interface LinkPlan { hub:{x:number;y:number}; controller:{x:number;y:number}; status:string; transfer?:{tick:number; amount:number; result:number} }
interface ColonyBudget {
  baseFloor?:number; industryBacklog?:number; recovery?:ReturnType<typeof import('../economy.funding').forecast>;

  pressureSince?:number; pressure?:"grow"|"retire"|"hold"; measuredSpawnLoad?:number; expansionProvision?:number; stored:number; reserveFloor:number; reserveTarget:number; constructionEnergy:number; fortificationEnergy:number;
  rampartUpkeep:number; spending:number; engineerWork:number; remoteTarget:number; remoteNetIncome:number;
  localNetIncome:number; reserveRecovery:number; stockDeltaPerTick:number; sampleTick:number; sampleStore:number;
  fortificationHits:number; fortificationStage:number; desiredEngineerWork:number; desiredSpending:number; activeRemoteIncome:number; remoteDemand:number; remoteShortfall:number; reserveDraw:number; reason:string;
}

interface MaturePlan {
  policyKey?:string;
  buildingArea?:number[];
  version: number;
  status: string;
  buildings: BuildingPosition[];
  labInputs?: Array<{x:number;y:number}>;
  cursor: number;
  labCursor: number;
  footprint: string;
  insideTiles: number;
}

interface PerimeterMigration {
 approvedAt:number; plannedAt:number; phase:string; reason:string;
 legacyWalls:Array<{x:number;y:number}>; conversions:Array<{x:number;y:number}>;
 guard?:{x:number;y:number;creep?:string}; completedAt?:number;
 lastAction?:{tick:number;x:number;y:number;action:string;result:number};
}

interface CombatProfile {
 // Optional body-order multipliers and surviving self-heal by first live part.
 armor?:number[];healAt?:number[];observedHits?:number[];
 id:string;owner:string;kind:string;x:number;y:number;parts:Record<string,number>;boosts:Record<string,number>;
 attack:number;ranged:number;heal:number;dismantle:number;move:number;weight:number;reduction:number;effectiveHits:number;maxHits:number;hits:number;ttl:number;fatigue:number;
}
interface TowerFire {
 id:string; energy:number; shots:number; incoming:number; damage:number; life:number;
}
interface DefenseFocus {
 id:string; heal:number; towers:TowerFire[]; fire:number; kill:number|null; protected:boolean; danger:number;
}
interface DefenseProgress {
  phase:'spawning'|'traveling'|'stalled'|'onStation'|'engaged'|'recovering';
  tick:number; expectedAt?:number; arrivedAt?:number; pos?:string; waits?:number; attempted?:boolean; retryAt?:number;
}
interface DefenseIncident {
 progress?:Record<string,DefenseProgress>; stalls?:number; towerEnergy?:number; firstDamage?:number;
 shots?:{tick:number;byId:Record<string,{target:string;tower:boolean}>};
 focus?:DefenseFocus; requests?:SpawnRequest[]; rejected?:Record<string,string>;
 arrivals?:Record<string,number>; coordinated?:boolean; rally?:boolean;

 since:number;lastThreat:number;mode:'clear'|'hold'|'evacuate'|'escort'|'intercept'|'tower';reason:string;
 assigned:string[];roster:Array<{name:string;readyAt:number;lost?:boolean;sponsor?:string;body?:BodyPartConstant[]}>;spawned:number;spent:number;losses:number;
 clearance:string;clearSince?:number;lastClear?:number;age?:number;eta?:number;contactIn?:number;request?:SpawnRequest;fallbacks:string[];
}

interface ActorSample {
  actor:string; role:string; room:string; caller:string; kind:string;
  calls:number; cpu:number; ops:number; opsSamples:number; incomplete:number;
  hits:number; repeated:number; lastFailure?:string;
}
interface CpuProfile {
  version?:string; shard?:string; complete?:boolean;
  actorRoom?:string; actors?:ActorSample[]; truncated?:boolean;
  jobs?:Record<string,{count:number;cpu:number}>;
  from:number; to:number; ticks:number; remaining:number;
  shared:Record<string,number>; rooms:Record<string,Record<string,number>>;
  total:number; overhead:number; unattributed:number;
}
interface BotMemory {
  profileTicks?:number;
  profileRoom?:string;
  cpu?: {target:number; history?:CpuHistory; previousProfile?:CpuProfile;
    pressure?:{average:number;early:number;tail:number;suppressed:boolean};
    deferred:Record<string,{since:number;reason:string;force?:string;cursor?:number}>; last?:Record<string,number>; scope?:string;mission?:string;changed?:number;pending?:string; profile?:CpuProfile};
}
