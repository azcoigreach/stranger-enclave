'use strict';
let generation;
module.exports.loop=function(){
  if(!generation)generation=Memory.generations=(Memory.generations||0)+1;
  require('bot').loop();
  if(Game.time%10)return;
  const m=Memory.enclave,r=Game.rooms.W7N6,c=m.colonies.W7N6;
  console.log('OBS '+JSON.stringify({t:Game.time,generation,alerts:m.alerts,observation:global.economyReport?.().block,market:m.market,flows:c.tradeFlows,
    credits:Game.market.credits,bank:r.storage.store,terminal:r.terminal.store,outstanding:Object.values(Game.market.orders).reduce((sum,o)=>sum+o.remainingAmount,0),
    tx:[...Game.market.incomingTransactions,...Game.market.outgoingTransactions].filter(t=>t.order).map(t=>[t.resourceType,t.amount,t.order.price])}));
};
