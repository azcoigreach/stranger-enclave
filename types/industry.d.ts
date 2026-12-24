type IndustryStock = Partial<Record<ResourceConstant,number>>;
type IndustryStore = StructureStorage | StructureTerminal | StructureLab;
interface IndustryJob { market?:boolean; targetEnergy?:number; from: Id<IndustryStore>; to: Id<IndustryStore>; resource: ResourceConstant; amount: number }
interface IndustryBatch { product: MineralCompoundConstant; reagents: [MineralConstant|MineralCompoundConstant,MineralConstant|MineralCompoundConstant]; quantity: number; finishStock?: number }
interface IndustryRoom {
  targets?: IndustryStock;
  boostLabs?: Id<StructureLab>[];
  stock: IndustryStock;
  transit: IndustryStock;
  demand: IndustryStock;
  batch?: IndustryBatch;
  inputs?: Record<string,ResourceConstant>;
  reaction: string;
  mining: string;
  haul?: IndustryJob;
  minerNeeded?: boolean;
  staging?:{destination:string;resource:ResourceConstant;amount:number;energy:number};
  marketAction?:number;
  marketStage?:{resource:ResourceConstant;amount:number;until:number};
  recoveringEnergy?: boolean;
  terminal?: string;
  receipts?: IndustryStock;
  delivered?: IndustryStock;
  miners?: Id<Creep>[];
  observedTick?: number;
  shipment?: {tick:number; destination:string; resource:ResourceConstant; amount:number; tag:string;fee?:number};
}
interface ColonyRecord { forwardCash?:number; relief?:{worker:string; sponsor:string; readyAt:number}; industry?:IndustryRoom; industryProject?:{type:BuildableStructureConstant; requiredStorage:number;cost?:number} }
interface CreepMemory { industryConstruction?:boolean; reliefReturning?:boolean; industryJob?:IndustryJob; mineralReturning?:boolean }
interface GameMap { hasTerminalConnection?(from:string,to:string):boolean }

declare const STRUCTURE_TERMINAL_NODE: 'terminalNode';
interface IntelRecord { terminalNode?:{x:number;y:number;hits?:number;active:boolean;state:'active'|'regrowing'|'ruin'} }

interface BotMemory {
  market?:{reason:string;lastBuy?:number;pending?:{id:string;room:string;tick:number;buy:boolean};lastReceiptTick?:number;feeWait?:{room:string;tick:number};bid?:{room:string;tick:number;price:number;amount:number;id?:string}};
}
