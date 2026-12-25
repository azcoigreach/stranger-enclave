"""RCL3 local economy, one blocked source or two working sources. No donor."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
objs.clear()
control = variant == 'healthy'
walls = {(x, y) for x in range(8, 11) for y in range(28, 31)} - {(10, 30)}
if control:
    walls = {(9, 29), (38, 33)}
room_terrain = {home: ''.join('1' if x in (0,49) or y in (0,49) or (x,y) in walls else '0'
                            for y in range(50) for x in range(50))}
obj('controller',42,12,user=owner,level=3,progress=0,downgradeTime=20001)
obj('spawn',25,25,name='Station',user=owner,hits=5000,hitsMax=5000,
    store={'energy':300},storeCapacityResource={'energy':300})
for i in range(5):
    obj('extension',22+i*2,22,user=owner,hits=1000,hitsMax=1000,
        store={'energy':50},storeCapacityResource={'energy':50})
obj('source',9,29,energy=3000,energyCapacity=3000)
if control:
    obj('source',38,33,energy=3000,energyCapacity=3000)
for i in range(6 if control else 3):
    creep('worker'+str(i),'bootstrap',['work','carry','move']*2,38+i,15)
    objs[-1]['ageTime'] = 800 + i*110
creep('earlyMiner' if variant=='reverse' else 'minerA','miner',['work']*(5 if control else 4)+['move'],10 if control else 11,30 if control else 29)
objs[-1]['ageTime'] = 650
for i,(x,y) in enumerate([(10,30),(11,30),(11,31),(10,31),(12,29),(12,30)]):
    if control and not i:
        x,y = 9,30
    creep('haulA'+str(i),'hauler',['carry','move']*(3 if i<4 else 2),x,y)
    objs[-1]['ageTime'] = 1050 + i*80
if control:
    creep('minerB','miner',['work']*5+['move'],37,32)
    objs[-1]['ageTime'] = 950
    for i in range(3):
        creep('haulB'+str(i),'hauler',['carry','move']*4,36+i,31)
        objs[-1]['ageTime'] = 720 + i*175

(dest/'observation-hook.cjs').write_text("""
module.exports=async(storage,s)=>{
  if(s.t===400)await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'mining-reset');
};""")
