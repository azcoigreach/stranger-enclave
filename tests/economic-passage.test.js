'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {world}=require('./defense-fixture');
const {position}=require('./harness');

function scenario(){
  const w=world(),{h,home,remote}=w;
  const name=remote.room.name,origin=position(0,3,home.room.name);
  const goal={home:home.room.name,room:name,x:8,y:3,range:1,id:'source',kind:'mine'};
  home.room.storage.pos=origin;
  const objects=remote.objects[h.constants.FIND_STRUCTURES],terrain=new Set();
  // A small eight-way weighted oracle. The home boundary is the left end
  // of the fixture; callbacks still see each real fixture room.
  function install(){
    h.context.PathFinder.search=(from,goal,opts)=>{
      opts.roomCallback(home.room.name);
      const grid=opts.roomCallback(name),queue=[[0,from.x,from.y,[]]],seen=new Set();
      while(queue.length){
        queue.sort((a,b)=>a[0]-b[0]);const [cost,x,y,path]=queue.shift(),key=x+','+y;
        if(seen.has(key))continue;seen.add(key);
        if(Math.max(Math.abs(x-goal.pos.x),Math.abs(y-goal.pos.y))<=goal.range)return {path,cost,incomplete:false,ops:seen.size};
        for(let nx=x-1;nx<=x+1;nx++)for(let ny=y-1;ny<=y+1;ny++){
          const k=nx+','+ny;if(nx<0||nx>8||ny<0||ny>6||seen.has(k)||terrain.has(k)||grid===false||grid.get(nx,ny)===255)continue;
          queue.push([cost+(grid.get(nx,ny)||1),nx,ny,[...path,position(nx,ny,name)]]);
        }
      }
      return {incomplete:true,path:[],cost:0,ops:seen.size};
    };
    h.Game.getObjectById=id=>objects.find(s=>s.id===id);
  }
  function wall(x,y,hits=5000){
    const s={id:x+','+y,structureType:'constructedWall',pos:position(x,y,name),hits,hitsMax:0};
    objects.push(s);return s;
  }
  function line(x){return Array.from({length:7},(_,y)=>wall(x,y,y===3?100:10000));}
  install();w.observe();
  h.Memory.enclave.colonies[goal.home].budget={stored:80000,reserveFloor:1000,engineerWork:0};
  const plan=()=>h.load('operations.passage').plan(h.Memory.enclave,goal,origin,250);
  return {...w,name,origin,goal,objects,terrain,wall,line,plan,install};
}
test('an existing entrance or an occupied corridor needs no demolition',()=>{
  const w=scenario();w.line(4);w.objects.splice(0,1);
  w.remote.objects[w.h.constants.FIND_CREEPS]=[{pos:position(4,0,w.name)}];
  assert.equal(w.plan().reason,'OPEN');
});
test('a cheap wall into a terrain pocket loses to a complete return route',()=>{
  const w=scenario();const walls=w.line(4);walls[0].hits=1;
  for(const [x,y] of [[5,0],[5,1],[4,1]])w.terrain.add(x+','+y);
  assert.equal(w.plan().wall.id,'4,3');
});
test('indestructible terrain, protected walls, stale intel and exhausted searches fail closed',()=>{
  const w=scenario();const walls=w.line(4);
  for(const wall of walls)delete wall.hits;
  assert.equal(w.plan().reason,'NO_PASSAGE');
  walls[3].hits=100;walls[3].effects=[{}];assert.equal(w.plan().reason,'NO_PASSAGE');
  walls[3].effects=[];w.h.Memory.enclave.colonies[w.name]={perimeter:{tiles:[{x:4,y:3}]}};
  assert.equal(w.plan().reason,'NO_PASSAGE');
  w.h.Memory.enclave.intel[w.name].lastSeen--;assert.equal(w.plan().reason,'DEFERRED');
  w.observe();w.h.context.PathFinder.search=()=>({incomplete:true,path:[],ops:30000});assert.equal(w.plan().reason,'DEFERRED');
});
test('serialized shared job opens only the two blocking layers and stops before another dismantle',()=>{
  const w=scenario(),{h,goal,objects}=w;w.line(3);w.line(4);
  const module=()=>h.load('operations.passage'),m=()=>h.Memory.enclave;
  module().propose(m(),goal);module().propose(m(),{...goal,kind:'claim',id:'controller'});
  const worker=h.addWorker(w.remote.room,'crew');worker.memory.home=goal.home;worker.memory.role='passageWorker';
  const hits=[];
  function act(){
    const c=h.Game.creeps.crew;c.pos={...position(2,3,w.name),isNearTo:()=>true};
    c.dismantle=wall=>{hits.push(wall.id);objects.splice(objects.indexOf(wall),1);return 0;};
    w.observe();module().update(m());
  }
  m().passage.worker='crew';act();assert.deepEqual(hits,['3,3']);
  h.reset();w.install();h.Game.time++;act();assert.deepEqual(hits,['3,3','4,3']);
  h.Game.time++;act();assert.equal(m().passage,undefined);
  assert.equal(m().lastPassage.opened,2);assert.equal(m().lastPassage.objectives.length,2);
  assert.equal(objects.length,12);assert(objects.every(s=>s.hits===10000));
});
test('neutral wall survey distinguishes a blocked controller and exit from natural isolation',()=>{
  const {h,remote,home,observe,reset}=world(),room=remote.room,name=room.name;
  const intel=()=>h.Memory.enclave.intel[name];
  h.Game.map.describeExits=n=>n===name?{7:home.room.name,3:'W3N1'}:{3:name};
  room.getTerrain=()=>({get:(_x,y)=>y===25?0:1});
  room.controller.pos=position(45,24,name);
  remote.objects[h.constants.FIND_EXIT]=[position(0,25,name),position(49,25,name)];
  const wall={id:'barrier',structureType:'constructedWall',hits:500,hitsMax:10000,pos:position(25,25,name)};
  remote.objects[h.constants.FIND_STRUCTURES]=[wall];
  observe();
  assert.deepEqual(Array.from(intel().wallAccess.blocked,g=>g.id),['controller/'+name,'exit/'+name+'/W3N1']);
  reset();assert.equal(intel().wallAccess.walls[0].x,25);
  room.getTerrain=()=>({get:(x,y)=>y===25&&x!==35?0:1});
  h.Game.time+=101;observe();assert.equal(intel().wallAccess.blocked.length,0);
  remote.objects[h.constants.FIND_STRUCTURES]=[];observe();assert.equal(intel().wallAccess,undefined);
});
