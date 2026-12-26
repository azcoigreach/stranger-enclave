'use strict';
// Boost names stand for TOUGH. A list of ranges gives one entry per tower.
// Mobile fire is in RANGED_ATTACK parts, support is in adjacent HEAL parts.
// Traces are remaining hits after each tick in engine 4.3.0, zero on death.
// shots limits the last volley when fewer than all towers are needed.
const cases=[
  {name:'unboosted',body:['tough','move','attack'],ranges:[20,20,20],shots:2,trace:[0]},
  {name:'GO',body:['GO','move','attack'],ranges:[20],trace:[193,43,0]},
  {name:'GHO2',body:['GHO2','move','attack'],ranges:[20],trace:[225,100,0]},
  {name:'XGHO2',body:['XGHO2','move','attack'],ranges:[20],trace:[255,210,83,0]},
  {name:'mixed layers',body:['GO','move','XGHO2','tough','attack'],ranges:[17],trace:[303,229,57,0]},
  {name:'exact partial',body:['XGHO2','move','move','attack'],first:90,ranges:[5,5],shots:1,trace:[0]},
  {name:'second tower needed',body:['XGHO2','move','move','attack'],first:91,ranges:[5,5,5],shots:2,trace:[0]},
  {name:'concentrated with healing',body:['XGHO2','attack'],ranges:[20,20,20,20],heals:1,shots:3,trace:[0]},
  {name:'healing saves target',body:['XGHO2','move','move','attack'],first:90,ranges:[5],heals:1,trace:[12,0]},
  {name:'restored armor',body:['XGHO2','attack'],first:0,ranges:[],mobile:15,eta:1,heals:1,trace:[112,2,0]},
  {name:'tower and mobile',body:['XGHO2','attack'],first:18,ranges:[20],mobile:1,trace:[0]},
  {name:'mixed attack with healing',body:['XGHO2','move','attack'],ranges:[20],mobile:3,eta:1,heals:2,trace:[279,249,207,67,0]},
  {name:'depleted armor',body:['XGHO2','move','attack'],first:15,ranges:[20],heals:5,trace:[160,70,0]},
  {name:'per tick rounding',body:['GO','attack'],first:36,ranges:[],mobile:1,trace:[129,122,115,108,101,91,81,71,61,51,41,31,21,11,1,0]},
  {name:'partial rounds down',body:['GO','XGHO2','attack'],first:12,ranges:[20,20,20,20],shots:3,trace:[0]},
  {name:'crossing the last layer',body:['move','XGHO2','attack'],ranges:[20],heals:1,trace:[197,164,131,65,0]},
  {name:'inactive trailing TOUGH',body:['attack','XGHO2'],hits:[100,0],ranges:[20,20],shots:1,trace:[0]},
  {name:'inactive trailing HEAL',body:['attack','heal'],hits:[100,0],ranges:[],mobile:10,trace:[0]},
  {name:'waiting with inactive HEAL',body:['attack','heal'],hits:[100,0],ranges:[],mobile:10,eta:1,trace:[100,0]},
  {name:'armor after body rebuild',body:['attack','XGHO2'],hits:[100,0],ranges:[],mobile:3,trace:[70,61,52,43,34,25,16,7,0]},
  {name:'restored self heal',body:['heal','attack'],first:0,ranges:[],mobile:7,eta:1,heals:1,trace:[112,66,8,0]},
  {name:'self heal lost',body:['heal','heal','heal','attack'],first:61,ranges:[18],trace:[187,0]},
];
function parts(spec){
  return spec.body.map((type,i)=>{
    const hits=spec.hits?.[i]??(i===0?spec.first??100:100);
    return ['GO','GHO2','XGHO2'].includes(type)?{type:'tough',boost:type,hits}:{type,hits};
  });
}

const {world,enemy}=require('../defense-fixture');
const {position,store}=require('../harness');
function encounter(spec){
  const w=world(),{h,home}=w,name=home.room.name;
  const body=parts(spec);
  const target=enemy(w,home,body,{hits:body.reduce((n,p)=>n+p.hits,0)});
  if(spec.heals){
    const medic=enemy(w,home,Array(spec.heals).fill('heal'),{id:'medic',pos:position(20,19,name)});
    home.objects[h.constants.FIND_HOSTILE_CREEPS]=[target,medic];
  }
  const fired=[];
  const towers=spec.ranges.map((range,i)=>({id:'tower'+i,my:true,structureType:'tower',
    pos:position(20+range,20+i,name),store:store(1000,1000),
    attack(c){fired.push({id:this.id,target:c.id});return h.constants.OK;}}));
  home.objects[h.constants.FIND_STRUCTURES].push(...towers);
  function volley(){
    fired.length=0;
    w.observe();
    const memory=h.Memory.enclave;
    const colony=h.load('colony.snapshot').create(home.room);
    const foes=memory.intel[name].hostiles;
    const {p,focus}=h.load('defense.focus').assess(colony,foes).ranked.find(r=>r.p.id===target.id);
    // Hold focus fixed so the medic cannot become the preferred target.
    memory.defense={tick:h.Game.time,rooms:{[name]:{focus}}};
    h.load('defense.basic').run(colony);
    return {p,focus,fired,foes};
  }
  return {h,w,target,towers,volley};
}
module.exports={cases,parts,encounter};
