# The reserver must establish its own reservation. All signs start empty.
obj('controller', 13, 27, remote, level=0)
obj('source', 12, 25, remote, energy=1500, energyCapacity=1500)
creep('remote-miner', 'remoteMiner', ['work'] * 5 + ['move'], 12, 26, remote)
creep('remote-hauler', 'remoteHauler', ['carry', 'move'] * 4, 11, 25, remote)
creep('remote-reserver', 'reserver', ['claim', 'move'], 13, 26, remote)
for item in objs:
    if item.get('name') == 'worker0':
        item.update(x=39, y=23, store={'energy': 150})
