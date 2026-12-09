interface PassageGoal {home:string;room:string;x:number;y:number;range:number;kind:'mine'|'claim'|'scout'|'access';id:string}
interface PassageJob {goal:PassageGoal;objectives:string[];worker?:string;wall?:string;opened:number;started:number;reason:string;spent:number;expected:number}
interface BotMemory {passage?:PassageJob;lastPassage?:PassageJob & {finished:number}}
interface CreepMemory {passageReturn?:boolean}

interface IntelRecord {wallAccess?: {home:string;signature:string;tick:number;walls:Array<{x:number;y:number}>;blocked:PassageGoal[]}}
