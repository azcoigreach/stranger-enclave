"""An 81-room stock-engine block with eleven sponsors, northwest recon and one isolated room."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
objs.clear()
homes = {home,'W9N6','W9N5','W9N4','W8N5','W8N4','W7N4','W6N4','W5N4','W4N4','W3N4'}
room_terrain = {}
for a in range(1,10):
    for b in range(1,10):
        room = f'W{a}N{b}'
        def tile(x,y):
            if x not in (0,49) and y not in (0,49):
                return '0'
            dx,dy=int(x==0)-int(x==49),int(y==0)-int(y==49)
            other=f'W{a+dx}N{b+dy}'
            gateway=(x in (0,49) and 18<=y<=32) or (y in (0,49) and 18<=x<=32)
            return '0' if gateway and 1<=a+dx<=9 and 1<=b+dy<=9 and 'W1N1' not in (room,other) else '1'
        room_terrain[room]=''.join(tile(x,y) for y in range(50) for x in range(50))
        if room in homes:
            obj('controller',20,20,room,level=4,user=owner,progress=0,downgradeTime=200001)
            obj('spawn',25,25,room,name='Station'+room,user=owner,hits=5000,hitsMax=5000,store={'energy':300},storeCapacityResource={'energy':300})
        elif room=='W7N7' and variant!='interrupted':
            obj('controller',20,20,room,level=4,user=foe,progress=0,downgradeTime=200001)
        elif room=='W5N5':
            obj('keeperLair',21,21,room,user='3',nextSpawnTime=99999)
        else:
            obj('controller',20,20,room,level=0)
        obj('source',27,24,room,energy=1500,energyCapacity=1500)
creep('survey','scout',['move'],25,1,home)
(dest/'observation-hook.cjs').write_text("""
module.exports=async(storage,s)=>{
 if(s.t===2100)await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'survey-reset');
};""")
