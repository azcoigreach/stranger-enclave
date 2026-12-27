'use strict';
// One fixed, read-only console query for values absent from persistent Memory.
const {ScreepsAPI}=require(require.resolve('screeps-api',{paths:[process.env.SCREEPS_MCP_DIR]}));
const token=process.env.SCREEPS_TOKEN, shard='shard0';
const api=new ScreepsAPI({protocol:'https',hostname:'screeps.com',port:443,path:'/',token});
const prefix='economic-snapshot-'+process.pid+'-'+Date.now()+' ';
const expression=`JSON.stringify({tick:Game.time,version:require('version'),bucket:Game.cpu.bucket,rooms:Object.fromEntries(Object.values(Game.rooms).filter(r=>r.controller?.my).map(r=>{const p=roomReport(r.name).policy;return [r.name,{level:r.controller.level,progress:r.controller.progress??null,progressTotal:r.controller.progressTotal??null,storage:r.storage?.store.energy??null,terminal:r.terminal?.store.energy??null,current:p?.currentRemoteSources??null,desired:p?.desiredRemoteSources??null,affordable:p?.affordableRemoteSources??null,availableIncome:p?.availableIncome??null,action:p?.recommendedAction??null,constraint:p?.limitingConstraint??null,reserves:p?.reserves??null,investment:p?.investment??null,policy:p}]}))})`;
const timer=setTimeout(()=>process.exit(2),35000);
(async()=>{
  await api.socket.connect();
  await api.socket.subscribe('console',e=>{
    for(const result of e.data?.messages?.results||[]){
      if(!String(result).startsWith(prefix))continue;
      const data=JSON.parse(result.slice(prefix.length));
      process.stdout.write(JSON.stringify(data),()=>{clearTimeout(timer);api.socket.disconnect();process.exit(0);});
    }
  });
  const res=await fetch('https://screeps.com/api/user/console',{method:'POST',headers:{'X-Token':token,'Content-Type':'application/json'},body:JSON.stringify({expression:JSON.stringify(prefix)+'+'+expression,shard})});
  if(!res.ok)process.exit(2);
})().catch(()=>process.exit(2));
