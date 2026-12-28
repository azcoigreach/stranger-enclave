"""Two unfed workers prefer one 50-energy container. A second load is one step farther."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
objs.clear()
obj('controller', 32, 30, level=2, user=owner, progress=0, downgradeTime=9000)
obj('spawn', 33, 23, name='Home', user=owner, hits=5000, hitsMax=5000,
    store={'energy': 0}, storeCapacityResource={'energy': 300})
obj('source', 10, 10, energy=3000, energyCapacity=3000)
for x, y in [(20, 22), (19, 27)]:
    obj('container', x, y, hits=250000, hitsMax=250000, nextDecayTime=500,
        store={'energy': 50}, storeCapacity=2000)
for name, y in [('alice', 22), ('bob', 25)]:
    creep(name, 'bootstrap', ['work', 'carry', 'move', 'move'], 30, y)

(dest / 'observation-hook.cjs').write_text("""
module.exports = async (storage, sample) => {
  if (sample.t === 4) await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART, 'assignment-reset');
};
""")
