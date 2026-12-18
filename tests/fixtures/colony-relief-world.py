"""Relocated spawn in a young room beside a funded, staffed terminal owner."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
obj('controller', 10, 24, remote, level=3, user=owner, progress=0, downgradeTime=20000)
obj('spawn', 9, 25, remote, name='Child', user=owner, hits=5000, hitsMax=5000,
    store={'energy':300}, storeCapacityResource={'energy':300})
obj('source', 13, 26, remote, energy=3000, energyCapacity=3000)
obj('terminal', 40, 24, user=owner, hits=3000, hitsMax=3000,
    storeCapacity=300000, store={})
if variant == 'raid':
    next(o for o in objs if o['type']=='terminal')['store']={'energy':5000}
    next(o for o in objs if o['type']=='controller' and o['room']==remote).update(level=6,downgradeTime=100001)
    obj('storage',8,22,remote,user=owner,hits=10000,hitsMax=10000,storeCapacity=1000000,store={})
    obj('terminal',8,23,remote,user=owner,hits=3000,hitsMax=3000,storeCapacity=300000,store={})
    obj('tower',9,23,remote,user=owner,hits=3000,hitsMax=3000,storeCapacityResource={'energy':1000},store={})
    creep('receiver','distributor',['carry','move']*4,9,22,remote)
    creep('raider','enemy',['attack','move']*12,18,25,remote,foe)
    (dest/'enemy.js').write_text("""
module.exports.loop=()=>{const c=Game.creeps.raider;
  if(c && c.room.terminal && c.attack(c.room.terminal)===ERR_NOT_IN_RANGE)c.moveTo(c.room.terminal);};
""")

if variant == 'ground':
    next(o for o in objs if o['type']=='controller' and o['room']==remote).update(level=5,downgradeTime=100001)
    obj('storage',8,22,remote,user=owner,hits=10000,hitsMax=10000,storeCapacity=1000000,store={})
