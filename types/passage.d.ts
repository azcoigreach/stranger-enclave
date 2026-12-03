interface PassageGoal {home:string;room:string;x:number;y:number;range:number;kind:'mine'|'claim'|'scout';id:string}
interface PassageJob {goal:PassageGoal;objectives:string[];worker?:string;wall?:string;opened:number;started:number;reason:string;spent:number;expected:number}
interface BotMemory {passage?:PassageJob;lastPassage?:PassageJob & {finished:number}}
interface CreepMemory {passageReturn?:boolean}
