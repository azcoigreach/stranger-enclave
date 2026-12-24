interface SurveyLease {pending?:boolean;scout:string; since:number; kind:'routine'|'priority'|'campaign'}
interface RegionalSurvey {
  leases:Record<string,SurveyLease>;
  edges:Record<string,number>;
  pending?:Record<string,{home:string;tick:number}>;
  campaignAfter:number;
  loops:number;
}
interface BotMemory { survey?:RegionalSurvey }
interface CreepMemory {
  surveyBurst?:number;
  surveyRetries?:{from:string;to:string;until:number}[];
  surveyTrack?:{room:string;x:number;y:number;moved:number;crossings:{from:string;to:string;tick:number}[];
    best:number;advanced:number;goal?:string;next?:string;previousTile?:number;reversals?:number;reason?:string};
}
interface ColonyRecord {scoutDeferred?:number}
