interface RegionalSurvey {
  observations?:Record<string,{tick:number;id:string}>;
  observerRetry?:Record<string,number>;
}
interface IntelRecord {
  highway?:{
    deposits:Array<NpcPoint & {type:string;cooldown:number;lastCooldown:number;decayAt:number}>;
    banks:Array<NpcPoint & {hits:number;power:number;decayAt:number}>;
    portals:Array<NpcPoint & {destination:{shard:string;room:string}|{x:number;y:number;room:string};decayAt?:number}>;
    truncated?:boolean;
  };
}
interface HighwayPermit {
  home:string;objective:string;id:string;roles:string[];corridor:string[];expires:number;maxHops:number;
}
