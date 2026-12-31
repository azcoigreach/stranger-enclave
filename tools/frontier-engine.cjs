'use strict';
// In-memory stock engine for the frontier-map fixture only. No server connection.
// Use the matching launcher's Node binary and an isolated seed-private-world directory.
const fs=require('fs'),vm=require('vm'),path=require('path'),moduleAPI=require('module');
const [srv,dir,count]=process.argv.slice(2);
const root=srv+'/package/node_modules/@screeps/',engine=root+'engine/src/';
const req=moduleAPI.createRequire(engine+'processor.js'),_=req('lodash');
const db=Object.fromEntries(JSON.parse(fs.readFileSync(dir+'/db.json')).collections.map(c=>[c.name,c.data]));
const keyBy=rows=>Object.fromEntries(rows.map(row=>[row._id,row]));
const id=db['users.code'][0].user,users=keyBy(db.users);
if(db.rooms.length!==121||db['users.code'].length!==1||![1500,4500].includes(Number(count)))
  throw Error('Expected a 121-room frontier fixture and 1500 or 4500 ticks');
const objects=keyBy(db['rooms.objects']);
let events={},seq=500000;
const pf=require(root+'driver/lib/path-finder'),native=require(root+'driver/native/build/Release/native.node');
pf.init(native,db['rooms.terrain']);
const constants=require(root+'common/lib/constants'),system=require(root+'common/lib/system');
const noop=()=>{}, empty=()=>({inc:noop,execute:noop,update:noop,remove:noop});
let globals;
const driver=module.exports={constants,system,getWorldSize:()=>256,pathFinder:pf.create(native),config:{emit:noop,historyChunkSize:100},
 evalCode(m,g){const run=vm.runInContext('(function(module,exports,require){'+m.code+'\n})',g,{filename:m.name});run(m,m.exports,g.require);},
 bulkUsersWrite:empty,bulkFlagsWrite:empty,bulkUsersPowerCreeps:empty,getRoomStatsUpdater:empty,
 saveRoomEventLog:(room,e)=>{events[room]=e},mapViewSave:noop,activateRoom:noop,history:{upload:noop,saveTick:noop},saveRoomInfo:noop,roomsStatsSave:noop,sendNotification:noop,addRoomToUser:noop,removeRoomFromUser:noop,
 bulkObjectsWrite(){const changes=[];return {
  update(o,data){if(!o)return;const oid=typeof o==='object'?o._id:o;if(typeof o==='object')_.merge(o,data);changes.push(()=>{if(objects[oid])_.merge(objects[oid],data)})},
  insert(o){const uid=(seq++).toString(16).padStart(24,'0');changes.push(()=>objects[uid]={...o,_id:uid});return uid},
  remove(oid){changes.push(()=>delete objects[oid])},execute(){for(const f of changes)f()}
 }}
};
process.env.DRIVER_MODULE=__filename;
const game=req('./game/game'),utils=req('./utils');
const src=fs.readFileSync(engine+'processor.js','utf8').replace(/^#!.*\n/,'').split("driver.connect('processor')")[0];
const processRoom=new Function('require',src+'\nreturn processRoom;')(req);
const log={log:(...args)=>console.log(...args),addVisual:noop,getVisual:noop,clearVisual:noop,getVisualSize:()=>0};
function reset(){globals=vm.createContext({...constants,global:null});globals.global=globals}
const rooms=keyBy(db.rooms),terrainMap=Object.fromEntries(db['rooms.terrain'].map(t=>[t.room,t.terrain]));
const staticTerrainData=_.mapValues(terrainMap,t=>Uint8Array.from(t,Number)),gridData={};
for(const room of Object.keys(rooms)){
 const [x,y]=utils.roomNameToXY(room);
 const exits=gridData[x+','+y]={};
 for(let i=0;i<50;i++){
  const t=terrainMap[room];
  if(t[i]!=='1')exits.t=true;
  if(t[2450+i]!=='1')exits.b=true;
  if(t[i*50]!=='1')exits.l=true;
  if(t[i*50+49]!=='1')exits.r=true;
 }
}
const accounts=db['users.code'].map(c=>({user:c.user,modules:Object.fromEntries(Object.entries(c.modules).map(([k,v])=>[k.replaceAll('$DOT$','.'),v])),mem:db.env[0].data['memory:'+c.user]||'{}'}));
async function run(){
 for(let t=1;t<=+count;t++){
  const perRoom={};
  for(const a of accounts){
   if(t===1||t===31||t===2100){reset();a.context=globals;}
   const raw={get:()=>a.mem,set:s=>a.mem=s,segments:{}};
   const intents={list:{},set(k,n,v){(this.list[k]??={})[n]=v},remove(k,n){if(this.list[k])delete this.list[k][n]},push(k,v){(this.list[k]??=[]).push(v);return true},pushByName(k,n,v){((this.list[k]??={})[n]??=[]).push(v);return true}};
   // Dead scouts leave tombstones with a user ID but no vision.
   const userObjects=structuredClone(_.pick(objects,o=>o.user===a.user&&o.type!=="tombstone"));
   const visible=new Set(Object.values(userObjects).map(o=>o.room));
   const roomObjects=structuredClone(_.pick(objects,o=>visible.has(o.room)));
   const data={time:t,roomStatusData:{closed:{},novice:{},respawn:{}},rooms:_.pick(rooms,k=>visible.has(k._id)),users,user:users[a.user],roomObjects,userObjects,accessibleRooms:JSON.stringify(Object.keys(rooms)),mapGrid:{gridData},roomEventLog:_.mapValues(events,x=>JSON.stringify(x)),staticTerrainData,cpu:260,cpuBucket:10000,userCodeTimestamp:1,market:{orders:{all:{}},history:{}},transactions:{},flags:[],userPowerCreeps:{}};
   game.init(a.context,a.modules,data,intents,raw,log,[],Infinity,()=>0);
   const start=process.cpuUsage();game.run(a.user);const used=process.cpuUsage(start);
   if(a.user===id)console.error(used.user+used.system);
   if(raw._parsed)a.mem=JSON.stringify(raw._parsed);
   const input=utils.storeIntents(a.user,intents.list,data,{});
   for(const name of visible)(perRoom[name]??={})[a.user]={objects:input[name]||{}};
  }
  const groups=_.groupBy(objects,'room');
  for(const home of Object.keys(perRoom)){
   await processRoom(home,{intents:{users:perRoom[home]},roomObjects:structuredClone(keyBy(groups[home])),users,roomTerrain:[{terrain:terrainMap[home]}],gameTime:t,roomInfo:rooms[home],flags:[]});
  }
  for(const o of Object.values(objects))if(o.interRoom){Object.assign(o,o.interRoom);delete o.interRoom;}
 }
}
run().catch(e=>{console.error(e.stack);process.exitCode=1});
