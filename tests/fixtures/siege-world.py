obj('controller', 16, 26, remote, user=foe, level=2 if variant=='connected' else 4, progress=0, downgradeTime=1200 if variant=='connected' else 100000)
obj('source', 6, 32, remote, energy=3000, energyCapacity=3000)
obj('spawn', 10, 25, remote, user=foe, name='Target', spawning=None, hits=5000, hitsMax=5000, store={'energy':300}, storeCapacityResource={'energy':300})
obj('rampart',10,25,remote,user=foe,hits=1300,hitsMax=100000,nextDecayTime=800)
for x in range(8,13):
    for y in range(23,28):
        if x in (8,12) or y in (23,27):
            health = 1200 if (x,y)==(8,25) else 6000 if (x,y)==(8,24) else 1000000
            obj('constructedWall',x,y,remote,hits=health,hitsMax=1000000)
if variant=='connected':
    # A fallen defender supplies mixed cargo in addition to the destroyed spawn's ruin.
    obj('tombstone',10,24,remote,user=foe,creepBody=['carry','move'],creepId='fallen',creepName='fallen',creepTicksToLive=10,
        deathTime=1,decayTime=600,store={'H':240,'energy':180})
if variant=='repair':
    for i,(x,y) in enumerate([(9,24),(9,26)]):
        creep('repairer'+str(i),'',['work','carry','move']*6,x,y,remote,foe)
        objs[-1]['store']['energy']=300
    (dest/'enemy.js').write_text("""module.exports.loop=function(){
      const walls=Game.rooms.W6N6.find(FIND_STRUCTURES).filter(s=>s.structureType==='constructedWall');
      const damaged=walls.find(s=>s.pos.x===8&&((s.pos.y===25&&s.hits<1200)||(s.pos.y===24&&s.hits<6000)));
      if(damaged)for(const c of Object.values(Game.creeps))c.repair(damaged);
    };""")
if variant not in ('connected','repair'):
    obj('tower',5,20,remote,user=foe,hits=3000,hitsMax=3000,store={'energy':10},storeCapacityResource={'energy':1000})
    if variant=='refill':
        creep('refiller','',['carry','move']*10,5,21,remote,foe)
        objs[-1]['store']['energy']=500
    (dest/'enemy.js').write_text("""module.exports.loop=function(){
      const r=Game.rooms.W6N6,t=r.find(FIND_MY_STRUCTURES).find(s=>s.structureType==='tower');
      const hostile=r.find(FIND_HOSTILE_CREEPS).find(c=>c.memory===undefined||!c.my);
      if(t&&hostile){t.attack(hostile);const carrier=Game.creeps.refiller;if(carrier)carrier.transfer(t,RESOURCE_ENERGY,10);}
    };""")
