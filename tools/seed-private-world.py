"""Build a disposable launcher database from its bundled seed and this checkout."""
import base64
import json
import pathlib
import runpy
import sys
import zlib
root = pathlib.Path(__file__).resolve().parents[1]
dest = pathlib.Path(sys.argv[3])
dest.mkdir(exist_ok=False)
server = pathlib.Path(sys.argv[1]).resolve()
seed = server / 'package/node_modules/@screeps/launcher/init_dist'
d = json.loads((seed / 'db.json').read_text())
cs = {c['name']: c for c in d['collections']}

def rows(key):
    return cs[key]['data']
home, remote = ('W7N6', 'W6N6')
user = 'a1123272b261687'
foe = '17c332744f825c7'
env = rows('env')[0]['data']
env.update(tickRate=5, mainLoopPaused='0')
for u in rows('users'):
    if u['_id'] in (user, foe):
        u.update(cpu=300, active=1, gcl=0)
        u.pop('bot', None)
    else:
        u['active'] = 0
objs = rows('rooms.objects')
objs.clear()

def obj(typ, x, y, room=home, **kw):
    i = len(objs) + 1
    o = dict(type=typ, x=x, y=y, room=room, _id=f'{i:024x}', **kw)
    o['meta'] = dict(revision=0, created=1, version=0)
    o['$loki'] = i
    objs.append(o)
    return o['_id']

def building(typ, x, y, cap, hits):
    return obj(typ, x, y, user=user, store={'energy': cap}, storeCapacityResource={'energy': cap}, hits=hits, hitsMax=hits, **{'name': 'Sponsor'} if typ == 'spawn' else {})
obj('controller', 40, 23, level=8, user=user, progress=0, downgradeTime=200001)
building('spawn', 43, 24, 300, 5000)
obj('storage', 45, 25, user=user, hits=10000, hitsMax=10000, storeCapacity=1000000, store={'energy': 400000})
building('tower', 44, 22, 1000, 3000)
obj('observer', 42, 23, user=user, hits=500, hitsMax=500)
for i in range(40):
    building('extension', 24 + 2 * (i % 9), 4 + 2 * (i // 9), 200, 1000)
src = obj('source', 43, 28, energy=3000, energyCapacity=3000)
mem = {}

def creep(name, role, parts, x, y, room=home, owner=user):
    obj('creep', x, y, room, user=owner, name=name, body=[dict(type=t, hits=100) for t in parts], hits=100 * len(parts), hitsMax=100 * len(parts), spawning=False, fatigue=0, ageTime=1501, store={'energy': 0}, storeCapacity=50 * parts.count('carry'))
    if owner == user:
        mem[name] = dict(role=role, home=home, sourceId=src)
for i in range(3):
    creep('worker' + str(i), 'bootstrap', ['move', 'work', 'carry'] * 5, 36 + i, 25)
creep('miner', 'miner', ['work'] * 5 + ['move'], 42, 28)
creep('haul', 'hauler', ['carry', 'move'] * 10, 42, 27)
creep('dist', 'distributor', ['carry', 'move'] * 10, 44, 25)
creep('engineer', 'engineer', ['work', 'carry', 'move', 'move'] * 5, 40, 27)
fixture = root / 'tests/fixtures' / sys.argv[2]
variant = sys.argv[4] if len(sys.argv) > 4 else ''
scenario = runpy.run_path(str(fixture), init_globals=dict(obj=obj, creep=creep, objs=objs, home=home, remote=remote, foe=foe, dest=dest, variant=variant, json=json))
if 'configure_database' in scenario:
    scenario['configure_database'](d, cs)
room_terrain = scenario.get('room_terrain', {})
active = list(room_terrain) or [home, remote]
env['activeRooms'] = active
rooms = rows('rooms')
rooms[:] = [r for r in rooms if r['_id'] in active]
terrain = rows('rooms.terrain')
terrain[:] = [r for r in terrain if r['room'] in active]
for r in terrain:
    r['terrain'] = room_terrain.get(r['room']) or ''.join(('1' if (y in (0, 49) or x in (0, 49)) and (not (y in range(20, 31) and x == (49 if r['room'] == home else 0))) else '0' for y in range(50) for x in range(50)))
env['terrainData'] = base64.b64encode(zlib.compress(json.dumps(terrain).encode())).decode()
env['accessibleRooms'] = json.dumps(active)
env['memory:' + user] = json.dumps({'creeps': mem})
code = next((r for r in rows('users.code') if r['user'] == user))
mods = {f.stem.replace('.', '$DOT$'): f.read_text() for f in root.glob('*.js')}
mods['bot'] = mods.pop('main')
mods['main'] = fixture.with_suffix('.js').read_text().replace('SCENARIO_VARIANT', variant)
code.update(modules=mods, timestamp=3000000000000)
enemy_script = dest / 'enemy.js'
if enemy_script.exists():
    opponent = next(r for r in rows('users.code') if r['user'] == foe)
    opponent.update(modules={'main': enemy_script.read_text()}, timestamp=3000000000000)
    rows('users.code')[:] = [code, opponent]
else:
    rows('users.code')[:] = [code]
for c in cs.values():
    c['idIndex'] = [o['$loki'] for o in c['data']]
    c['maxId'] = max(c['idIndex'], default=0)
    c['binaryIndices'] = {}
(dest / 'db.json').write_text(json.dumps(d))
(dest / 'mods.json').write_text('{"mods":[],"bots":{}}')
