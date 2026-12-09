'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {world}=require('./defense-fixture');
test('overlay follows exact planned types, drops completed markers and leaves legacy walls unmarked',()=>{
  const {h,home}=world(),marks=[];
  home.room.visual={text:(label,x,y,style)=>marks.push([label,x,style.color])};
  const p=(type,x)=>({type,x,y:25});
  const record={perimeter:{tiles:[p('rampart',25)]},layout:{buildings:[p('constructedWall',23),p('tower',28)]},
    mature:{status:'RESERVED',buildings:[p('tower',28),p('extension',29)]}};
  const colony=h.load('colony.snapshot').create(home.room);
  colony.sites=[{structureType:'tower',pos:p('tower',28)}];
  const draw=()=>{marks.length=0;h.load('planning.visual').draw(colony,record);};
  draw();assert.deepEqual(marks.map(m=>m[0]),['T','E','R']);assert.equal(marks[0][2],'#ffe083');
  colony.structures.push({structureType:'tower',pos:p('tower',28),my:true});colony.sites=[];draw();
  assert.deepEqual(marks.map(m=>m[0]),['E','R']);
  colony.structures.pop();draw();assert.equal(marks[0][2],'#90d8ff');
});
