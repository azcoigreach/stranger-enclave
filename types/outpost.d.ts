interface KeeperTile {x:number;y:number}
interface LairObservation extends KeeperTile {id:string;spawnAt?:number}
interface KeeperSite extends KeeperTile {id:string;resource:ResourceConstant;available:boolean;tiles:(KeeperTile & {lairs?:string[]})[]}
interface IntelRecord {outpost?:{kind:string;lairs:LairObservation[];sites:KeeperSite[]}}
interface KeeperOperation {home:string;room:string;site:string;resource:ResourceConstant;reason:string;
  members:Record<string,{role:string;id?:string;expires:number}>;costs:Record<string,number>;deposits:Record<string,number>;
  escape?:{tick:number;path:{roomName:string;x:number;y:number}[]};guardTicks?:number;uptime:number;gaps:number;losses:number;lastTick?:number;travel:number}
interface BotMemory {keeperHistory?:Record<string,KeeperOperation>;keeper?:KeeperOperation}
interface NpcPoint extends KeeperTile {id:string}
interface NpcState {
  base:string;phase:string;roaming:boolean;coreClearedAt?:number;clearedAt?:number;truncated?:boolean;
  core?:NpcPoint & {level:number;deployAt?:number;collapseAt?:number};
  ruin?:NpcPoint & {decayAt:number};
  towers:Array<NpcPoint & {energy:number;active:boolean}>;
  containers:Array<NpcPoint & {used:number}>;
  ramparts:Array<NpcPoint & {hits:number}>;
  crossings:Array<{to:string;entry:KeeperTile;retreat:KeeperTile}>;
}
interface IntelRecord {npcState?:NpcState}
