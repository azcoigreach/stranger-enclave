'use strict';
const routes=require('territory.routes');
const intel=require('territory.intel');
const risk=require('operations.risk');

/** Complete tile search through observed friendly transit rooms. Only the named
 * objective can have exceptional ownership or lairs. A core closes any room.
 * @param {RoomPosition} origin @param {RoomPosition} goal @param {number} range
 * @param {BotMemory} memory @param {string} home @param {string} objective
 * @param {boolean} [occupancy] @param {boolean} [avoidEnemies] @param {string} [opening]
 * @param {(from:string,to:string)=>boolean} [allowExit] @param {boolean} [probe] */
function search(origin,goal,range,memory,home,objective,occupancy=true,avoidEnemies=false,opening,allowExit,probe=false){
  if(!routes.destination(home,memory)||!routes.destination(objective,memory)||!routes.destination(goal.roomName,memory))return null;
  const user=intel.username();
  const permit=(/** @type {string} */ name)=>{
    const record=memory.intel[name];
    if(!routes.transit(name,memory)||!record)return false;
    // A creep can leave its current room after the route has become unsafe.
    if(name===origin.roomName&&origin.roomName!==goal.roomName)return true;
    if(probe&&risk.towerClosed(record,name===objective))return false;
    if(name===objective)return !Game.rooms[name]?.find(FIND_STRUCTURES).some(s=>s.structureType===STRUCTURE_INVADER_CORE);
    return intel.safe(record,user);
  };
  if(!permit(origin.roomName)||!permit(goal.roomName))return null;
  const route=PathFinder.search(origin,{pos:goal,range},{plainCost:1,swampCost:5,maxOps:12000,
    roomCallback:name=>{
      if(!permit(name))return false;
      const mayCross=allowExit?(/** @type {string} */ next)=>allowExit(name,next)&&permit(next):permit;
      const room=Game.rooms[name],matrix=new PathFinder.CostMatrix();
      const finish=()=>{
        if(probe){
          risk.mask(memory.intel[name],matrix);
          for(const next of Object.values(Game.map.describeExits(name)||{}))
            risk.crossing(name,next,memory.intel[next],matrix);
        }
        return routes.borders(matrix,name,mayCross);
      };
      if(!room){
        for(const wall of memory.intel[name]?.wallAccess?.walls || [])matrix.set(wall.x,wall.y,255);
        return finish();
      }
      for(const s of room.find(FIND_STRUCTURES)){
        if(s.id===opening)continue;
        if(s.structureType===STRUCTURE_ROAD)matrix.set(s.pos.x,s.pos.y,1);
        else if(s.structureType!==STRUCTURE_CONTAINER&&!(s.structureType===STRUCTURE_RAMPART&&s.my))matrix.set(s.pos.x,s.pos.y,255);
      }
      for(const obj of [...room.find(FIND_SOURCES),...room.find(FIND_MINERALS),...(room.controller?[room.controller]:[])])
        matrix.set(obj.pos.x,obj.pos.y,255);
      if(occupancy)for(const c of [...room.find(FIND_CREEPS),...room.find(FIND_POWER_CREEPS)])
        if(origin.roomName!==c.pos.roomName||origin.x!==c.pos.x||origin.y!==c.pos.y)matrix.set(c.pos.x,c.pos.y,255);
      if(avoidEnemies&&!probe)for(const c of room.find(FIND_HOSTILE_CREEPS))
        for(let x=Math.max(0,c.pos.x-4);x<=Math.min(49,c.pos.x+4);x++)
          for(let y=Math.max(0,c.pos.y-4);y<=Math.min(49,c.pos.y+4);y++)matrix.set(x,y,255);
      return finish();
    }});
  return route.incomplete?null:route;
}
module.exports={search};
