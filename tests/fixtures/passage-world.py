obj('controller', 13, 27, remote, level=0)
obj('source', 12, 25, remote, energy=1500, energyCapacity=1500)
if variant == 'open-entrance':
    # The first exit leads to a pocket. A separate opening reaches both objectives.
    for y in range(1, 28):
        obj('constructedWall', 4, y, remote, hits=250000, hitsMax=300000000)
    for x in range(1, 4):
        obj('constructedWall', x, 27, remote, hits=250000, hitsMax=300000000)
    creep('route-miner','remoteMiner',['work']*5+['move']*5,1,24,remote)
    creep('route-reserver','reserver',['claim','move'],44,26)
else:
    for y in range(1, 49):
        obj('constructedWall', 5, y, remote, hits=1200 if y == 25 else 250000, hitsMax=300000000)
    creep('route-miner','remoteMiner',['work']*5+['move']*5,44,26)
creep('route-hauler','remoteHauler',['carry','move']*4,43,26)
(dest/'observation-hook.cjs').write_text("""
let released=false;
module.exports=async function(storage,sample){
  if(!released && sample.deposit>0){
    released=true;
    await storage.db.users.update({_id:'a1123272b261687'},{$set:{gcl:1000000}});
  }
};
""")
