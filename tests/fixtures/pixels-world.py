"""A quiet home with working generalists, a spawn, and one harvestable source."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
objs.clear()
obj('controller', 28, 25, user=owner, level=2, progress=0, downgradeTime=10001)
obj('spawn', 24, 24, user=owner, name='Home', store={'energy': 300},
    storeCapacityResource={'energy': 300}, hits=5000, hitsMax=5000)
obj('source', 24, 28, energy=3000, energyCapacity=3000)
for i in range(2):
    creep(f'worker{i}', 'bootstrap', ['work', 'carry', 'move'], 24 + i, 27)
