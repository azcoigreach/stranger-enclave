"""Stock two-room economics with home and remote contacts of a known body type."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
for o in objs:
    if o['type'] == 'tower':
        o['store']['energy'] = 0
    elif o['type'] == 'spawn':
        o['store']['energy'] = 10
    elif o.get('name') in ('haul', 'dist'):
        o['store']['energy'] = 500
obj('controller', 28, 20, remote, level=0)
obj('source', 8, 26, remote, energy=1500, energyCapacity=1500)
creep('outMiner','remoteMiner',['work','move'],7,26,remote)
creep('outHaul','remoteHauler',['carry','move'],6,26,remote)
for room,x in [(home,10),(remote,17)]:
    parts = ['tough']*15 + ['ranged_attack','move'] if variant == 'raid' else ['move']
    creep('visitor-'+room,'visitor',parts,x,24,room,foe)
(dest/'enemy.js').write_text("module.exports.loop=()=>{if(Game.time===55)for(const c of Object.values(Game.creeps))c.suicide();};")
