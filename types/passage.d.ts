interface PassageGoal {home:string;room:string;x:number;y:number;range:number;kind:'mine'|'claim'|'scout'|'access';id:string}
interface PassageJob {goal:PassageGoal;objectives:string[];worker?:string;wall?:string;walls?:string[];approach?:{roomName:string;x:number;y:number};energyBudget?:number;opened:number;started:number;reason:string;spent:number;expected:number}
interface BotMemory {passage?:PassageJob;lastPassage?:PassageJob & {finished:number}}
interface CreepMemory {passageReturn?:boolean}

interface WallOpeningEstimate {goal:string;wall:string;hits?:number;energyBudget:number;reason:'WAIT_FUNDS'|'FUNDED'|'BUDGET_EXHAUSTED'}
interface IntelRecord {wallAccess?: {home:string;signature:string;tick:number;walls:Array<{x:number;y:number}>;blocked:PassageGoal[];plan?:WallOpeningEstimate}}
interface PassageJob {retryPlan?:{at:number;wall?:string;sealed:boolean;wallCount?:number};verified?:{tick:number;wall:string;worker:string}}
