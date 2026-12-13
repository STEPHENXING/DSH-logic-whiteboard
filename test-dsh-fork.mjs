import {createHandler} from './host.mjs';
import assert from 'node:assert/strict';
const sample=(id,createdAt,events,cut=0,parentSession)=>({session:{id,createdAt,isSeeded:!!cut,parentSession},events,inheritedEventCount:cut});
const history=[{seq:0,time:1000,type:'user/message',data:{id:'5eba730b-8d48-448f-9516-2c091c316852'}},{seq:1,time:1200,type:'turn/end'}];
const cut=seq=>({seq,time:1200,type:'session/end-seed',data:{inherited:true}});
const parent=sample('p',1,history),child=sample('c',2,[...history,cut(2),{seq:3,time:1500,type:'turn/end'}],2),grand=sample('g',3,[...child.events,cut(4)],4);
const another=sample('z',1,[{...history[0],data:{id:'d42def92-d59f-44f5-afc6-285f1680d3b0'}},history[1]]);
async function query(logs,id){
 const handler=createHandler(undefined,undefined,{sessions:()=>logs.map(s=>({header:s.session})),readSession:key=>logs.find(s=>s.session.id===key)});
 const r=await handler(new Request('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'relatives',key:'dsh:'+id})}));
 handler.dispose();return r.json()
}
assert.deepEqual((await query([parent,child,another,grand],'p')).links.map(x=>x.child),['dsh:c']);
assert.deepEqual((await query([parent,child,another,grand],'c')).links.map(x=>x.parent),['dsh:p','dsh:c']);
assert.equal((await query([parent,child,sample('z',1,history)],'c')).ambiguous,1);
assert.equal((await query([parent,child,sample('z',1,history)],'p')).links.length,0);
assert.equal((await query([parent,sample('b',2,[...history,cut(2)],2,'explicit')],'p')).links.length,0);
assert.equal((await query([parent,sample('b',2,history)],'p')).links.length,0);
console.log('PASS inherited cut, child, grandchild, explicit parent, ambiguous, missing marker, different IDs');
