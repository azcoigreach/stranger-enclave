'use strict';

const keyBy=rows=>Object.fromEntries(rows.map(row=>[row._id,row]));

// Resolve every room against the same tick before applying border crossings.
async function finishTick({processRoom,objects,perRoom,users,terrainMap,rooms,gameTime}){
  const groups=Object.groupBy(Object.values(objects),o=>o.room);
  for(const home of Object.keys(perRoom)){
    await processRoom(home,{
      intents:{users:perRoom[home]},
      roomObjects:structuredClone(keyBy(groups[home]??[])),
      users,roomTerrain:[{terrain:terrainMap[home]}],gameTime,roomInfo:rooms[home],flags:[],
    });
  }
  for(const o of Object.values(objects)){
    if(o.interRoom){
      Object.assign(o,o.interRoom);
      delete o.interRoom;
    }
  }
}

module.exports={keyBy,finishTick};
