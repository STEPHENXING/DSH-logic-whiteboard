import {askDsh,dshText,bridge} from './bridge.mjs';
import {askCodex} from './codex.mjs';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import os from 'node:os';
import {payload,fingerprint} from './synthesis.mjs';
import shared from './shared.cjs';
const cwd=os.tmpdir(),signal=new AbortController().signal;
const user=(seq,rpcId)=>({event:{seq,type:'user/message',data:{source:{rpcId}}}});
const answer=(seq,text)=>({event:{seq,type:'assistant/message',data:{message:{content:[{type:'text',text}]}}}});
const end={event:{seq:7,type:'turn/end',data:{reason:{kind:'completed'}}}};
const records=id=>[answer(2,'旧内容'),user(4,id),answer(6,'只取这轮'),end];
assert.equal(dshText(records('a'),3,'a'),'只取这轮');
assert.throws(()=>dshText(records('b'),3,'a'));
assert.throws(()=>dshText([...records('a'),user(5,'b')],3,'a'));
assert.throws(()=>dshText(records('a').slice(0,-1),3,'a'));
const context=(kind,rpcId)=>({event:{seq:5,type:'user/message',data:{source:{kind,rpcId}}}});
assert.equal(dshText([...records('a'),context('runtime-context'),context('skill-catalog'),context('time-context')],3,'a'),'只取这轮');
for(const event of [context('runtime-context','b'),context('other')])assert.throws(()=>dshText([...records('a'),event],3,'a'));
let r;
const api={
 state:async()=>({cursor:3}),create:async x=>x,fork:async()=>({sessionId:'fork'}),
 prompt:async x=>{r=x;return {accepted:true}},
 wait:async()=>({reason:'idle',state:{cursor:7}}),events:async()=>({records:records(r.requestId)})
};
for(const mode of ['fork','direct',undefined]){
 const out=await askDsh({api,id:mode?'source':undefined,mode,cwd,text:'单独问题',signal});
 assert.equal(out.text,'只取这轮');assert.equal(out.id,r.sessionId);assert.equal(r.content[0].text,'单独问题');
 if(mode)assert.equal(out.id,mode==='fork'?'fork':'source')
}
const driver=bridge({controller:()=>api,detect:async()=>({dsh:true}),sessions:async()=>[{header:{id:'source',cwd}}]},()=>{},new Map());
const card={topic:'课题',sources:[{key:'dsh:source',text:'甲'},{key:'dsh:other',text:' '},{key:'dsh:x',text:'乙'}]};
const data=payload(card);
assert.equal(shared.researchPrompt(data),'我有研究1的结果如下：【甲】\n研究2的结果如下：【乙】\n请根据上述研究结果，研究下面的问题【课题】');
const obj=payload({...card,pendingJob:{kind:'research',target:'dsh',cwd}});
await assert.rejects(driver.execute(obj,signal),/授权/);obj.route.consent=true;
assert.equal((await driver.execute(obj,signal)).advice,'只取这轮');assert.match(r.content[0].text,/勿执行/);
obj.route.cwd='C:\\missing';await assert.rejects(driver.execute(obj,signal),/变化/);
assert.notEqual(fingerprint(data),fingerprint(obj));
const threadId=randomUUID();
const launch=()=>{
 const p=new EventEmitter();p.stdin=new PassThrough();p.stdout=new PassThrough();
 const receive=x=>p.stdout.write(JSON.stringify(x)+'\n');
 p.stdin.on('data',raw=>{
  const m=JSON.parse(raw.toString());
  if(!m.id)return;
  const result=m.method==='thread/start'?{thread:{id:threadId,cwd},sandbox:{type:'readOnly'},approvalPolicy:'never'}:
    m.method==='turn/start'?{turn:{id:'wanted'}}:{};
  receive({id:m.id,result});
  if(m.method==='turn/start'){
   for(const [id,tid,text] of [['wanted','other','错会话'],['other',threadId,'错轮次'],['wanted',threadId,'正确']]){
    receive({method:'turn/completed',params:{threadId:tid,turn:{id,status:'completed',items:[{id:'out',type:'agentMessage',text}]}}})
   }
  }
 });p.kill=()=>{};return p
};
assert.equal((await askCodex({exe:'test',cwd,text:'示例',launch,signal,timeout:3000})).text,'正确');
const branch={id:randomUUID(),hash:'a'.repeat(64),target:'dsh',kind:'branch',ask:'分支问题',consent:true,cwd};
const node={key:'dsh:source',pendingJob:branch};
const same=await driver.execute(payload(node),signal);
assert.equal(same.session.key,'dsh:fork');assert.equal(r.content[0].text,'分支问题');
const wrong={...node,pendingJob:{...branch,cwd:'Z:\\does-not-exist'}};
await assert.rejects(driver.execute(payload(wrong),signal),/变化/);
assert.throws(()=>payload({...node,pendingJob:{...branch,consent:false}}));
const fake=bridge({controller:()=>api,detect:async()=>({dsh:true}),sessions:async()=>[{header:{id:'source',cwd}}],dispatch:async()=>({id:'source',type:'dsh',text:'拒绝原会话'})},()=>{},new Map());
await assert.rejects(fake.execute(payload(node),signal),/独立分支/);
console.log('PASS DSH mocked API / consent / project recheck / gaps / cross-turn and cross-session rejection');
import {jobManager} from './synthesis.mjs';
import {storage} from './host.mjs';
import path from 'node:path';
import fs from 'node:fs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'board-restart-')),store=storage(dir);
branch.hash=fingerprint(payload(node));
const saved=store.save({boards:[{name:'a',log:[],nodes:[{...node,x:0,y:0,parent:''}]}],index:0},'');
assert.equal(saved.event,'saved');
const start={action:'synthesizeStart',rev:saved.rev,key:node.key,job:branch};
const status={action:'synthesizeStatus',job:branch};
let prompts=0,release;
const apiWait={...api,prompt:async args=>{
 prompts++;assert.equal(store.recall(branch),'dsh:fork');
 return new Promise(res=>{release=()=>res({accepted:false})})
}};
const slow=bridge({controller:()=>apiWait,detect:async()=>({dsh:true}),sessions:()=>[{header:{id:'source',cwd}}]},()=>{},new Map());
const old=jobManager(store,slow.execute);
assert.equal(old.action(start).state,'running');
await new Promise(res=>setImmediate(res));
assert.equal(old.action(status).session.key,'dsh:fork');
assert.equal(old.action(status).state,'running');
const recovered=jobManager(store,slow.execute);
for(const q of [start,status]){
 const result=recovered.action(q);
 assert.equal(result.state,'failed');assert.equal(result.session.key,'dsh:fork');
 assert.equal(recovered.action({...q,job:{...branch,hash:'b'.repeat(64)}}).session,undefined)
}
assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir,'branch-receipts',branch.id+'.json')))).sort(),['at','hash','id','key']);
release();await new Promise(res=>setImmediate(res));
assert.equal(old.action(status).state,'failed');assert.equal(old.action(status).session.key,'dsh:fork');
const bad=jobManager({...store,recall:null,remember(){throw Error('mock')}} ,slow.execute);
bad.action(start);await new Promise(res=>setImmediate(res));
assert.equal(bad.action(status).session.key,'dsh:fork');assert.equal(bad.action(status).state,'failed');
assert.equal(prompts,1);
for(const x of [old,recovered,bad])x.dispose();
console.log('PASS DSH early fork receipt, prompt failure, restart without resend, invalid hash, storage failure');
