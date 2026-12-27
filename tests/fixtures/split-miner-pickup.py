"""Two miners at a home source, with a nearly empty drop in reach and a backlog one step farther."""
source = next(o for o in objs if o['type'] == 'source')
x, y = source['x'], source['y']
miner = next(o for o in objs if o.get('name') == 'miner')
miner.update(x=x-1, y=y, body=miner['body'][2:], hits=400, hitsMax=400)
creep('second-miner', 'miner', ['work', 'work', 'move'], x-1, y+1)
hauler = next(o for o in objs if o.get('name') == 'haul')
hauler.update(x=x, y=y+2, body=hauler['body'][:12], hits=1200, hitsMax=1200,
              storeCapacity=300, store={'energy': 155})
obj('energy', x-1, y, energy=3321, resourceType='energy')
obj('energy', x-1, y+1, energy=3, resourceType='energy')
