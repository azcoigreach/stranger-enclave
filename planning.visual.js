'use strict';
const policy = require('defense.policy');
const labels = {spawn:'Sp',extension:'E',tower:'T',storage:'St',link:'Li',lab:'La',terminal:'Te',
  factory:'F',observer:'O',nuker:'N',powerSpawn:'PS',extractor:'Ex',road:'·',container:'C',
  constructedWall:'W',rampart:'R'};

/** Draw the unbuilt portion of the adopted plan. A site remains visible until it becomes a structure.
 * @param {ColonySnapshot} colony @param {ColonyRecord} record @param {()=>boolean} [allowed] @param {number} [offset] */
function draw(colony,record,allowed,offset=0) {
  const batch=require('core.config').pressure.visualBatch;
  let checked=0;
  const visual=colony.room.visual;
  if (!visual) return;
  const key=(/** @type {string} */ type,/** @type {{x:number,y:number}} */ p)=>type+'/'+p.x+'/'+p.y;
  const drawn=new Set(colony.structures.filter(s=>!('my' in s) || s.my).map(s=>key(s.structureType,s.pos)));
  const sites=new Set(colony.sites.map(s=>key(s.structureType,s.pos)));
  const perimeter=policy.plan(record);
  const mature=record.mature?.status==='RESERVED' && (!record.perimeterProposal || perimeter===record.perimeterProposal)
    ? record.mature.buildings : [];
  const links=record.links ? [record.links.hub,record.links.controller].map(p=>({...p,type:STRUCTURE_LINK})) : [];
  // The perimeter already supplies all authorized barriers, including any in the historical layout.
  const established=(record.layout?.buildings||[]).filter(p=>p.type!==STRUCTURE_WALL && p.type!==STRUCTURE_RAMPART);
  const plan=[...established,...mature,...links,...(perimeter?.tiles||[])];
  // Re-evaluate completed structures and duplicates even when resuming.
  for(let i=0;i<plan.length;i++){
    const index=(offset+i)%plan.length;
    const p=plan[index];
    const id=key(p.type,p);
    if (drawn.has(id)) continue;
    if(allowed && checked++%batch===0 && !allowed())return index;
    drawn.add(id);
    const color=sites.has(id)?'#ffe083':p.type===STRUCTURE_WALL?'#eb9090':p.type===STRUCTURE_RAMPART?'#78e8a6':'#90d8ff';
    visual.text(labels[p.type] || p.type.slice(0,2),p.x,p.y+0.17,{font:0.46,color,stroke:'#15212c',strokeWidth:0.08,opacity:0.85});
  }
}
module.exports={draw};
