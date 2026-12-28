'use strict';
function finish(w,reset=false){
 for(let i=0;i<600 && !w.h.Memory.enclave.colonies[w.room.name].perimeter?.version;i++){
  if(reset && (i===1 || i>100 && i%7===6))w.h.reset();
  w.h.load('planning.envelope').run(w.colony(),w.h.Memory.enclave.colonies[w.room.name],()=>true);
 }
 return w.h.Memory.enclave.colonies[w.room.name];
}
module.exports={finish};
