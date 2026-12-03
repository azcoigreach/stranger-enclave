interface Campaign {assault?:{spawn:string;status:'present'|'unknown'|'destroyed';target?:string;opening?:string;tick:number;
  towers:Record<string,number>;hits:Record<string,number>;repair:Record<string,number>;lastFire?:number;
  damage?:number;confirmed?:number;lastTarget?:string;stalled?:number;window?:{objective:string;since:number;best:number};shots?:number;refill?:number}}
