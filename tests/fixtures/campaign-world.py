"""Seeded objects for the disposable campaign engine scenario."""
obj('controller', 24, 30, remote, user=foe, level=4, downgradeTime=100000, safeMode=1000 if variant == 'safe' else 0)
obj('source', 9, 26, remote, energy=3000, energyCapacity=3000)
creep('exposed', '', ['work', 'carry', 'move'], 8, 26, remote, foe)
if variant == 'boosted':
    creep('reinforcement', '', ['ranged_attack', 'heal', 'move', 'move'] * 8, 10, 25, remote, foe)
    for part in objs[-1]['body']:
        if part['type'] == 'heal':
            part['boost'] = 'XLHO2'
if variant == 'reinforcement':
    creep('reinforcement', '', ['ranged_attack', 'heal', 'move', 'move'] * 8, 10, 25, remote, foe)
    reinforcer = objs.pop()
    for part in reinforcer['body']:
        if part['type'] == 'heal':
            part['boost'] = 'XLHO2'
    del reinforcer['$loki'], reinforcer['meta']
    (dest / 'observation-hook.cjs').write_text("\nlet injected=false;\nmodule.exports=async function(storage,sample){\n  if(!injected&&sample.campaign?.phase==='engagement'){\n    injected=true;\n    await storage.db['rooms.objects'].insert(" + json.dumps(reinforcer) + ');\n  }\n};\n')
