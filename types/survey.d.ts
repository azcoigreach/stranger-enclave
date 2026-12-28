interface SurveyLease {pending?:boolean;scout:string; since:number; kind:'routine'|'priority'|'campaign'}
interface RegionalSurvey {
  leases:Record<string,SurveyLease>;
  privateApproaches?:boolean;
  edges:Record<string,number>;
  pending?:Record<string,{home:string;tick:number}>;
  campaignDanger?:{room:string;tick:number;strikes:number};
  campaignAfter:number;
  loops:number;
}
interface BotMemory { survey?:RegionalSurvey }
interface CreepMemory {
  surveyStrandedSince?:number;
  surveyBurst?:number;
  surveyRetries?:{from:string;to:string;until:number}[];
  surveyTrack?:{room:string;x:number;y:number;moved:number;crossings:{from:string;to:string;tick:number}[];
    returnedFrom?:string;pendingReturn?:string;
    recovery?:{reason:string;action:string;to?:string;retryAt?:number;started?:number};
    outbound?:string;best:number;advanced:number;goal?:string;next?:string;previousTile?:number;reversals?:number;reason?:string};
}
interface ColonyRecord {scoutDeferred?:number;scoutSuppressedSince?:number}
