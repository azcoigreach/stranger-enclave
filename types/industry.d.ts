type IndustryStock = Partial<Record<ResourceConstant,number>>;
type IndustryStore = StructureStorage | StructureTerminal | StructureLab;
interface IndustryJob { from: Id<IndustryStore>; to: Id<IndustryStore>; resource: ResourceConstant; amount: number }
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
  recoveringEnergy?: boolean;
  terminal?: string;
  receipts?: IndustryStock;
  delivered?: IndustryStock;
  miners?: Id<Creep>[];
  observedTick?: number;
  shipment?: {tick:number; destination:string; resource:ResourceConstant; amount:number; tag:string};
}
interface ColonyRecord { relief?:{worker:string; sponsor:string; readyAt:number}; industry?:IndustryRoom; industryProject?:{type:BuildableStructureConstant; requiredStorage:number} }
interface CreepMemory { reliefReturning?:boolean; industryJob?:IndustryJob; mineralReturning?:boolean }
interface GameMap { hasTerminalConnection?(from:string,to:string):boolean }

declare const STRUCTURE_TERMINAL_NODE: 'terminalNode';
interface IntelRecord { terminalNode?:{x:number;y:number;hits?:number;active:boolean;state:'active'|'regrowing'|'ruin'} }
