interface TransportPoint {roomName:string;x:number;y:number}
interface Crossing {
  segment:string;from:string;to:string;exit:ExitConstant;arrival:TransportPoint;plain:number;swamp:number;road:number;
  ticks:number;expires:number;visible:boolean
}
interface TransportQuote {
  checked:number;moves:number;capacity:number;origin:TransportPoint;pickup:TransportPoint;hub:TransportPoint;retreat:string;
  loaded:Crossing[];empty:Crossing[];congestion:number;expires:number;ticks:number;
  predicted:number;replacement:number;escort:number;repair:number;loss:number;net:number
}
type CargoRoute = Pick<TransportQuote,'hub'|'checked'|'moves'|'capacity'|'expires'|'loaded'>;
interface CreepMemory {
  cargoRoute?:CargoRoute;
  corridor?:TransportQuote;freightWait?:number;freightStale?:string;recoveryHub?:string
}
