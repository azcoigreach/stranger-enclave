'use strict';
const fs=require('node:fs');
const path=require('node:path');
const storage=require(path.join(process.argv[2],'@screeps/common')).storage;
const stop=Number(process.argv[4]);
const hook=path.join(process.cwd(),'observation-hook.cjs');
const onSample=fs.existsSync(hook)?require(hook):null;
storage._connect().then(()=>storage.pubsub.subscribe('user:a1123272b261687/console',async message=>{
  const envelope=JSON.parse(message);
  if(envelope.error)fs.appendFileSync('errors.log',envelope.error+'\n');
  for(const line of envelope.messages?.log||[]){
    if(!line.startsWith('OBS '))continue;
    const sample=JSON.parse(line.slice(4).replaceAll('&#x22;','"'));
    fs.appendFileSync('samples.jsonl',JSON.stringify(sample)+'\n');
    if(onSample)await onSample(storage,sample);
    if(sample.t>=stop)process.exit(0);
  }
})).catch(error=>{console.error(error);process.exit(1);});
