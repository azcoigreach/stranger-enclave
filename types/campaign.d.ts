interface CampaignPoint {x:number;y:number;roomName:string}
interface CampaignSurvey {tick:number;safeUntil:number;towers:{x:number;y:number;energy:number;active?:boolean}[];
  barriers:{x:number;y:number;hits:number}[];spawns:{x:number;y:number;hits:number;ready:number}[];refill:number}
interface IntelRecord {campaignSurvey?:CampaignSurvey}
interface Campaign {siege?:{tick:number;travel?:number;barrierHits:number;firingTicks:number;reason:string};home:string;room:string;owner:string;phase:string;reason:string;retry:string;signature:string;
  objective?:string;budget:number;spent:number;lossLimit:number;minimum:number;members:string[];losses:number;
  rally:CampaignPoint;started:number;progress:number;bestHits:number;recon?:string;approach?:CampaignPoint[];
  retreat?:CampaignPoint[];routeTick?:number;travel?:number}
interface BotMemory {campaign?:Campaign}
interface ColonyRecord {campaignReserve?:number}
