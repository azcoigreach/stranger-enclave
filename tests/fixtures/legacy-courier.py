"""Settle a v0.2.120 courier's last-tick transfer at the upgrade boundary."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
next(o for o in objs if o['type'] == 'controller')['level'] = 6
next(o for o in objs if o['type'] == 'storage')['store']['energy'] = 102650
obj('terminal', 45, 24, user=owner, hits=3000, hitsMax=3000, store={'energy': 17}, storeCapacity=300000)
creep('last-courier', 'industryHauler', ['carry'] * 7 + ['move'] * 4, 44, 24)
next(o for o in objs if o.get('name') == 'last-courier').update(ageTime=12, store={'energy': 350})
obj('controller', 10, 20, remote, level=0)
(dest / 'observation-hook.cjs').write_text("""
module.exports=async(storage,s)=>{
  if(s.t===11)await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'legacy-courier');
};""")
