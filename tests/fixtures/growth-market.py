"""Two players with real stock terminals and a historical price series on a disposable shard."""
from copy import deepcopy
owner=next(o['user'] for o in objs if o['type']=='spawn')
next(o for o in objs if o['type']=='controller').update(level=6,downgradeTime=100001)
bank=next(o for o in objs if o['type']=='storage')
bank['store']={'energy':{'bid':90000,'purchase':102000,'sale':160000}[variant],'H':4800 if variant=='sale' else 3000}
obj('terminal',44,25,user=owner,hits=3000,hitsMax=3000,storeCapacity=300000,store={'energy':0 if variant=='purchase' else 2000})
obj('mineral',34,22,mineralType='H',mineralAmount=10000,density=1)
creep('courier','industryHauler',['carry','move']*6,44,26)
obj('controller',12,25,remote,user=foe,level=6,downgradeTime=100001)
obj('terminal',13,25,remote,user=foe,hits=3000,hitsMax=3000,storeCapacity=300000,store={'energy':50000})
obj('spawn',14,25,remote,user=foe,name='Vendor',hits=5000,hitsMax=5000,storeCapacityResource={'energy':300},store={'energy':300})
def configure_database(db,collections):
    for u in collections['users']['data']:
        if u['_id'] in (foe,owner):u['money']=20000000*1000
    stats=collections.get('market.stats')
    if not stats:
        stats=deepcopy(collections['market.orders'])
        stats.update(name='market.stats',data=[])
        collections['market.stats']=stats
        db['collections'].append(stats)
    for resource in ('energy','H'):
        for day in range(1,9):
            i=len(stats['data'])+1
            stats['data'].append({'_id':str(i),'$loki':i,'meta':{'revision':0,'created':1,'version':0},
                'date':f'2026-11-{day:02d}','resourceType':resource,'avgPrice':140,'volume':12000,'stddevPrice':2,'transactions':5})
(dest/'enemy.js').write_text("""
module.exports.loop=()=>{
 const bank=Game.rooms.W6N6.terminal;
 if('VARIANT'==='bid'){
   const bid=Game.market.getAllOrders({type:ORDER_BUY,resourceType:RESOURCE_ENERGY}).find(o=>o.roomName==='W7N6' && o.amount>0);
   if(bid && !bank.cooldown)Game.market.deal(bid.id,Math.min(1200,bid.amount),bank.room.name);
 }else if(!Memory.posted){
   const sale='VARIANT'==='sale';
   Memory.posted=Game.market.createOrder({type:sale?ORDER_BUY:ORDER_SELL,resourceType:sale?'H':RESOURCE_ENERGY,
     price:sale?200:90,totalAmount:5000,roomName:bank.room.name})===OK;
 }
};
""".replace('VARIANT',variant))
(dest/'observation-hook.cjs').write_text("""
let restarted=false;
module.exports=async(storage,s)=>{if(!restarted && s.t>=450){
  restarted=true;await storage.pubsub.publish(storage.pubsub.keys.RUNTIME_RESTART,'growth-market');
}};
""")
