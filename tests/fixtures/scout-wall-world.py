"""Four connected rooms. Campaign recon lies beyond an abandoned barrier."""
rooms = ['W8N6', home, remote, 'W5N6']
room_terrain = {}
for index, room in enumerate(rooms):
    def tile(x, y):
        if y in (0, 49):
            return '1'
        if x == 0 or x == 49:
            connected = index > 0 if x == 0 else index < len(rooms) - 1
            return '0' if connected and 22 <= y <= 28 else '1'
        return '0'
    room_terrain[room] = ''.join(tile(x, y) for y in range(50) for x in range(50))
for name in (rooms[0], remote, rooms[-1]):
    obj('controller', 21, 25, name, level=0)
    obj('source', 23, 28, name, energy=1500, energyCapacity=1500)
weak_hits = 2000001 if variant == 'live-strength' else 390000
for y in range(1, 49):
    obj('constructedWall', 6, y, remote, hits=weak_hits if y == 25 else 2500000, hitsMax=0)
creep('survey', 'scout', ['move'], 1, 25, remote)
objs[:] = [o for o in objs if o['type'] != 'observer']
