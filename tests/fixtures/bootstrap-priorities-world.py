"""RCL 4 home with two source crews, before or after the storage buildout."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
objs.clear()
banking = variant == 'storage-hauler'
obj('controller', 20, 12 if banking else 18, user=owner, level=4, progress=310000, downgradeTime=40001)
obj('spawn', 19, 26, user=owner, name='Home', store={'energy': 300},
    storeCapacityResource={'energy': 300}, hits=5000, hitsMax=5000)
for x in ((13, 15, 17, 19, 21) if banking else (15, 17, 19)):
    for y in ((28, 30, 32, 34) if banking else (28, 30)):
        obj('extension', x, y, user=owner, store={'energy': 50},
            storeCapacityResource={'energy': 50}, hits=1000, hitsMax=1000)
if banking:
    obj('tower', 18, 24, user=owner, store={'energy': 1000},
        storeCapacityResource={'energy': 1000}, hits=3000, hitsMax=3000)
    obj('storage', 20, 24, user=owner, store={'energy': 0},
        storeCapacity=1000000, hits=10000, hitsMax=10000)
    creep('distributor', 'distributor', ['carry', 'move'] * 6, 20, 25)
else:
    for kind, x, y, progress, total in [('tower', 18, 24, 230, 5000),
                                        ('extension', 22, 24, 0, 3000),
                                        ('storage', 20, 24, 0, 30000)]:
        obj('constructionSite', x, y, user=owner, structureType=kind,
            progress=progress, progressTotal=total)
sources = [(9, 37), (34, 40)] if banking else [(13, 22), (29, 22)]
for index, (x, y) in enumerate(sources):
    obj('source', x, y, energy=3000, energyCapacity=3000)
    obj('energy', x, y + 1, energy=1000 if banking else 2000, resourceType='energy')
    creep(f'miner{index}', 'miner', ['work'] * 5 + ['move'], x, y + 1)
    for j in range(2 + index):
        creep(f'haul{index}-{j}', 'hauler', ['carry', 'move'] * 3, x + 1, y + 1 + j)
for i in range(8 if banking else 6):
    creep(f'worker{i}', 'bootstrap', ['work', 'carry', 'move'] * 3, 16 + i, 20)
