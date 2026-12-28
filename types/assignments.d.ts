type ReleaseReason = 'DEATH' | 'TARGET_LOST' | 'TIMEOUT' | 'PREEMPTED' | 'PRIORITY' |
  'INVALID' | 'BLOCKED' | 'COMPLETE' | 'REJECTED' | 'FAULT';

type MissionType = 'SURVEY' | 'DEFEND' | 'GUARD';
interface CreepMemory {
  lastArrival?: {type:MissionType; room:string; tick:number};
  surveyOwner?: Id<Creep>;
}

interface Assignment {
  missionSince?: number;
  onSite?: boolean;
  owner: Id<Creep>;
  role?: string;
  source?: string;
  room?: string;
  home?: string;
  type: string;
  target: string;
  priority: number;
  shared?: boolean;
  amount: number;
  progress: number;
  expires: number;
}

interface AssignmentLedger {
  jobs: Record<string, Assignment>;
  acquired: number;
  reasons: Partial<Record<ReleaseReason, number>>;
  last?: {name:string; tick:number; reason:ReleaseReason; type:string; target:string};
}

interface BotMemory { assignments?: AssignmentLedger }

interface AssignmentPolicy<T extends {id:string}> {
  type: string;
  priority: number;
  shared?: boolean;
  demand: number;
  capacity: (target:T) => number;
  select: (available:(target:T)=>number) => T|null;
  remaining: (target:T) => number;
  execute: (target:T, amount:number) => 'TRAVEL'|'COMPLETE'|'BLOCKED'|'REJECTED';
}

interface WorkerTurn {
  assignments?: ReturnType<typeof import('../core.assignments').create>;
  evacuated?: Set<string>;
}
