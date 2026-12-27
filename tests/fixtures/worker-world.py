"""Isolate four worker trips without new spawns, tower intents or new site placement."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
objs.clear()
obj('controller', 10, 10, level=4, user=owner, progress=0, downgradeTime=40001)
obj('spawn', 32, 22, name='Home', user=owner, hits=5000, hitsMax=5000,
    store={'energy': 250}, storeCapacityResource={'energy': 300})
for x in range(10, 20, 2):
    obj('extension', x, 28, user=owner, store={'energy': 50},
        storeCapacityResource={'energy': 50}, hits=1000, hitsMax=1000)
obj('storage', 20, 32, user=owner, hits=10000, hitsMax=10000,
    store={'energy': 200000}, storeCapacity=1000000)
obj('source', 9, 40, energy=3000, energyCapacity=3000)
obj('energy', 26, 35, energy=160, resourceType='energy')
obj('rampart', 32, 12, user=owner, hits=1, hitsMax=3000000, nextDecayTime=100)
obj('constructionSite', 38, 31, user=owner, structureType='tower', progress=0, progressTotal=5000)
for name, x, y in [('alice', 12, 12), ('bob', 19, 22), ('carol', 14, 35), ('engineer', 16, 12)]:
    role = 'engineer' if name == 'engineer' else 'bootstrap'
    creep(name, role, ['work', 'carry', 'carry', 'move', 'move', 'move'], x, y)
    if name != 'carol':
        objs[-1]['store']['energy'] = 100

(dest / 'observation-hook.cjs').write_text("""
module.exports = async (storage, sample) => {
  if (sample.t === 4) await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART, 'travel-reset');
};
""")
