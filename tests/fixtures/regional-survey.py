"""An 81-room stock-engine block with eleven sponsors, northwest recon and one isolated room."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
objs.clear()
homes = {home,'W9N6','W9N5','W9N4','W8N5','W8N4','W7N4','W6N4','W5N4','W4N4','W3N4'}
links = None
if variant=='split':
    homes={home,'W9N8','W4N4'}
    links=[(home,'W7N5'),('W9N8','W9N7'),('W4N4','W4N3'),('W4N3','W4N2'),('W4N2','W3N2')]
elif variant=='corner-recovery':
    homes={home}
    links=[(home,'W8N6'),(home,'W7N5')]
elif variant in ('campaign-only','campaign-danger'):
    homes={home}
    links=[(home,'W7N7')]
elif variant=='stranded':
    homes={home,'W4N6'}
    links=[(home,'W6N6'),('W6N6','W5N6'),('W5N6','W4N6'),('W4N6','W4N5'),
           (home,'W7N5'),('W7N5','W6N5'),('W6N5','W5N5'),('W5N5','W4N5')]
if links is not None:
    links={frozenset(link) for link in links}
room_terrain = {}
for a in range(1,10):
    for b in range(1,10):
        room = f'W{a}N{b}'
        def tile(x,y):
            if x not in (0,49) and y not in (0,49):
                return '0'
            dx,dy=int(x==0)-int(x==49),int(y==0)-int(y==49)
            other=f'W{a+dx}N{b+dy}'
            if links is not None and frozenset((room,other)) not in links:return '1'
            gateway=(x in (0,49) and 18<=y<=32) or (y in (0,49) and 18<=x<=32)
            if variant=='corner-recovery' and {room,other}=={home,'W7N5'} and x==1:
                gateway=True
            return '0' if gateway and 1<=a+dx<=9 and 1<=b+dy<=9 and 'W1N1' not in (room,other) else '1'
        room_terrain[room]=''.join(tile(x,y) for y in range(50) for x in range(50))
        if room in homes:
            obj('controller',20,20,room,level=4,user=owner,progress=0,downgradeTime=200001)
            obj('spawn',25,25,room,name='Station'+room,user=owner,hits=5000,hitsMax=5000,store={'energy':300},storeCapacityResource={'energy':300})
            for i in range(5):
                obj('extension',30+i,22,room,user=owner,hits=1000,hitsMax=1000,store={'energy':50},storeCapacityResource={'energy':50})
            for i in range(2):
                creep('local-'+room+'-'+str(i),'bootstrap',['work','carry','move'],23+i,22,room)
                # Local staffing is held constant in this isolated scouting benchmark.
                objs[-1]['ageTime']=6001
        elif room=='W6N5' and variant=='stranded':
            obj('controller',20,20,room,level=4,user=foe,progress=0,downgradeTime=200001)
        elif room=='W7N7' and variant!='interrupted':
            obj('controller',20,20,room,level=4,user=foe,progress=0,downgradeTime=200001)
        elif room=='W5N5' and variant!='stranded':
            obj('keeperLair',21,21,room,user='3',nextSpawnTime=99999)
        else:
            obj('controller',20,20,room,level=0)
        obj('source',27,24,room,energy=1500,energyCapacity=1500)
if variant=='campaign-danger':
    creep('danger','intruder',['attack','move'],24,24,'W7N7',foe)
if variant=='corner-recovery':
    creep('survey','scout',['move'],1,48,home)
elif variant not in ('campaign-only','campaign-danger'):
    creep('survey','scout',['move'],25,25 if variant=='campaign-capacity' else 1,home)
if variant=='campaign-capacity':
    for room in ['W3N4','W4N4',home]:
        creep('routine-'+room,'scout',['move'],26,25,room)
if variant=='stranded':
    creep('obstruction','intruder',['attack','move'],22,23,'W6N6',foe)
    # An independent stationary observer supplies native room vision as the threat leaves.
    creep('bridge-watch','fixtureObserver',['move'],10,10,'W6N6')
    creep('corridor-watch','fixtureObserver',['move'],10,10,'W6N5')

(dest/'observation-hook.cjs').write_text("""
module.exports=async(storage,s)=>{
 if(s.t===2100)await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'survey-reset');
 if('VARIANT'==='campaign-danger'&&s.t===700)await storage.db['rooms.objects'].removeWhere({name:'danger'});
 if('VARIANT'==='stranded'){
   const db=storage.db['rooms.objects'];
   if(s.t===10){
     await db.removeWhere({room:'W7N6',type:'spawn'});
     await db.update({room:'W7N6',type:'controller'},{$set:{user:'17c332744f825c7'}});
   }
   if(s.t===250)await db.update({room:'W6N5',type:'controller'},{$set:{level:0,user:null}});
   if(s.t===75)await db.removeWhere({name:'obstruction'});
 }
};""".replace('VARIANT',variant))
