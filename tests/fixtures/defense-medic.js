'use strict';
const {world,enemy,defender}=require('../defense-fixture');
const {position}=require('../harness');

module.exports=function squad(weapon='ranged_attack',body=['move','heal']){
  const w=world(),{h,home}=w,name=home.room.name;
  home.spawn.spawning={name:'busy',remainingTime:200};
  const target=enemy(w,home,[...Array(9).fill('tough'),weapon]);
  const fighter=defender(w,['move','ranged_attack'],'archer');
  const medic=defender(w,body,'medic');
  fighter.pos=position(23,20,name);
  medic.pos=position(23,21,name);
  const plan=()=>{
    w.update();
    return h.Memory.enclave.defense.rooms[name];
  };
  function wins(extra=[],eta=0){
    const profile=h.load('defense.threat').profile;
    const p=profile(target);
    const team=[fighter,medic].map(c=>({creep:c,profile:profile(c),eta:c===fighter?eta:0}));
    return h.load('defense.force').wins({heal:0,towers:[]},p,[p,...extra.map(profile)],team);
  }
  return {...w,target,fighter,medic,name,plan,wins};
};
