"""RCL 4 backlog in a disposable world, with two operating source crews."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
objs.clear()
obj('controller', 20, 18, user=owner, level=4, progress=310000, downgradeTime=40001)
obj('spawn', 19, 26, user=owner, name='Home', store={'energy': 300},
    storeCapacityResource={'energy': 300}, hits=5000, hitsMax=5000)
for x in (15, 17, 19):
    for y in (28, 30):
        obj('extension', x, y, user=owner, store={'energy': 50},
            storeCapacityResource={'energy': 50}, hits=1000, hitsMax=1000)
for kind, x, y, progress, total in [('tower', 18, 24, 230, 5000),
                                    ('extension', 22, 24, 0, 3000),
                                    ('storage', 20, 24, 0, 30000)]:
    obj('constructionSite', x, y, user=owner, structureType=kind,
        progress=progress, progressTotal=total)
for index, x in enumerate((13, 29)):
    obj('source', x, 22, energy=3000, energyCapacity=3000)
    obj('energy', x, 23, energy=2000, resourceType='energy')
    creep(f'miner{index}', 'miner', ['work'] * 5 + ['move'], x, 23)
    for j in range(2 + index):
        creep(f'haul{index}-{j}', 'hauler', ['carry', 'move'] * 3, x + 1, 23 + j)
for i in range(6):
    creep(f'worker{i}', 'bootstrap', ['work', 'carry', 'move'] * 3, 16 + i, 20)
