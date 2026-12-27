interface CpuWindow {
  version:string; shard:string; gcl:number; rooms:number; limit:number; target:number;
  from:number; to:number; ticks:number; peak:number; overTarget:number; overLimit:number;
  bucketStart:number; bucketEnd:number; bucketMin:number; pixels:number;
  creepsStart:number; creepsEnd:number; profiled:number;
}
interface CpuAccumulator extends CpuWindow { sum:number; top:number[] }
interface CpuResult extends CpuWindow {
  point:'afterVisuals'; reason:string; mean:number; p95:number;
  perRoom:number|null; targetPercent:number|null; limitPercent:number|null;
}
interface CpuHistory {
  current?:CpuAccumulator; completed:CpuResult[]; partial:CpuResult[];
}
