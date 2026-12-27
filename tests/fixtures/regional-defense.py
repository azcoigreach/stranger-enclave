"""Use the 13-room CPU workload without its two scheduled raid injections."""
from pathlib import Path
import runpy

seed = runpy.run_path(str(Path(__file__).with_name('cpu-world.py')),
                      init_globals={**globals(), 'variant':'normal-13'})
room_terrain = seed['room_terrain']
configure_database = seed['configure_database']
owner = seed['owner']
room = 'W8N6'
def one(kind):
    return next(o for o in objs if o['room']==room and o['type']==kind)
one('storage')['store']['energy'] = 102198
one('spawn')['spawning'] = dict(name='reserve',needTime=36,spawnTime=37)
creep('reserve','hauler',['carry','move']*6,25,25,room)
objs[-1]['spawning'] = True
if variant in ('pair', 'trio', 'medic-focus', 'falloff'):
    if variant == 'falloff':
        one('tower').update(x=43,y=25,store={'energy':500})
        creep('interceptor','defender',['move']*12+['attack']*12,18,25,room)
    else:
        one('tower').update(type='road', hits=5000, hitsMax=5000, nextDecayTime=1000)
    if variant in ('trio','medic-focus'):
        for name,x in [('left',23),('right',25)]:
            creep(name,'defender',['move']*7+['ranged_attack']*7,x,22,room)
        creep('support','defender',['move','heal'],24,22,room)
    creep('raider','enemy',['tough']*9+['move']*10+['ranged_attack'],23,25,room,foe)
    creep('medic','enemy',['move']*10+['heal']*10,22,25,room,foe)
else:
    one('tower').update(x=42,y=20,store={'energy':241})
    obj('tower',36,14,room,user=owner,hits=3000,hitsMax=3000,storeCapacityResource={'energy':1000},store={})
    if variant == 'raid':
        creep('raider','enemy',['tough']*16+['move']*25+['ranged_attack']*3+['work']*4+['attack']*2,42,19,room,foe)
        creep('medic','enemy',['move']*25+['heal']*25,31,35,room,foe)
for o in objs:
    if o.get('user')==foe:
        o['ageTime']=1041
(dest/'enemy.js').write_text("""
module.exports.loop=()=>{
  const a=Game.creeps.raider,h=Game.creeps.medic;
  if(h)h.heal(a&&h.pos.isNearTo(a)&&a.hits<a.hitsMax?a:h);
  if(!a)return;
  const focusMedic=""" + ("Game.time%10<5" if variant=='medic-focus' else "false") + """;
  const victim=a.pos.findClosestByRange(FIND_HOSTILE_CREEPS,{filter:c=>c.getActiveBodyparts(focusMedic?HEAL:RANGED_ATTACK)});
  const asset=a.pos.findClosestByRange(FIND_HOSTILE_STRUCTURES,{filter:s=>['tower','spawn'].includes(s.structureType)});
  if(asset)a.dismantle(asset);
  if(victim&&a.pos.inRangeTo(victim,3))a.rangedAttack(victim);
  else if(asset)a.rangedAttack(asset);
};
""")
(dest/'observation-hook.cjs').write_text("""
module.exports=async(storage,s)=>{
  if(s.t===30)await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'defense-reset');
};
""")
