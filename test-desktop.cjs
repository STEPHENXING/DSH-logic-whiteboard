'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID:id}=require('node:crypto'),{spawnSync}=require('node:child_process');
const {desktop}=require('./claude.cjs'),{handle}=require('./register-hook.cjs'),{setup}=require('./setup-hooks.cjs'),{inbox}=require('./inbox.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'board-test-')),dir=path.join(root,'Claude-3p','claude-code-sessions','one','two');
function put(key,opts={},d=dir){
 fs.mkdirSync(d,{recursive:true});
 fs.writeFileSync(path.join(d,'local_'+key+'.json'),JSON.stringify({sessionId:'local_'+key,title:'Same',...opts}))
}
const a=id(),b=id(),c=id(),cli=id(),p={forkedFromSessionId:'local_'+a};
put(a);put(b,{...p,cliSessionId:cli});put(c,p);
put(id(),{...p,isArchived:true});put(id(),{...p,lineageDetached:true});put(id(),p,dir+'other');
put(id(),p,path.join(dir,'waiting-input'));put(id(),{...p,sessionId:'local_'+id()});
const x=id(),y=id();put(x,{forkedFromSessionId:'local_'+y});put(y,{forkedFromSessionId:'local_'+x});
const d=desktop([root]);assert.equal(d.relatives(a).links.length,2);assert.equal(d.relatives(b).links[0].parent,'claude:'+a);
assert.equal(d.relatives(x).links.length,0);assert.equal(d.lookupCli(cli),b);assert.ok(d.incomplete);
const q=inbox(root),opt={roots:[root],base:root};
const prompt='登记到 DSH 白板',event={hook_event_name:'UserPromptSubmit',session_id:cli,prompt};
assert.equal(handle('claude',{...event,prompt:'请解释'+prompt},opt),undefined);
assert.equal(handle('claude',{...event,agent_id:'child'},opt).decision,'block');
assert.equal(q.list().length,0);
assert.equal(handle('claude',event,opt).decision,'block');
assert.equal(q.list()[0].key,'claude:'+b);
handle('claude',event,opt);assert.equal(q.list().length,1);
put(id(),{cliSessionId:cli});assert.equal(desktop([root]).lookupCli(cli),undefined);
assert.match(handle('claude',event,opt).reason,/无法唯一/);
assert.equal(handle('codex',event,opt).decision,'block');
const ag={lastUserInput:prompt,hookEventName:'PreInvocation',conversationId:a};
assert.equal(handle('agy',{...ag,rootConversationId:b},opt).terminationBehavior,'terminate');
assert.equal(q.list().length,2);
assert.equal(handle('agy',ag,opt).terminationBehavior,'terminate');
assert.equal(q.list().length,3);
for(const r of q.list()){
 assert.equal(q.consume(r.nonce,'claude:'+a),false);
 assert(q.consume(r.nonce,r.key));assert(!q.consume(r.nonce,r.key))
}
assert.throws(()=>q.publish('claude:../../'));assert.equal(q.read('../x'),undefined);
// Simulate a new Desktop session for which the first prompt precedes the metadata.
// The Desktop process and the DSH host read independently. The hook must not
// wait for the file which the Desktop process writes after the hook exits.
const home2=fs.mkdtempSync(path.join(os.tmpdir(),'board-first-prompt-'));
const firstLocal=id(),firstCli=id();
const launched=spawnSync(process.execPath,['register-hook.cjs','claude'],{
 env:{...process.env,USERPROFILE:home2,HOME:home2,LOCALAPPDATA:home2,APPDATA:home2},
 input:JSON.stringify({...event,session_id:firstCli}),encoding:'utf8',timeout:5000,windowsHide:true
});
assert.equal(launched.status,0);assert.equal(JSON.parse(launched.stdout).decision,'block');
const inbox2=inbox(path.join(home2,'.thread-board'),[home2]);
assert.equal(inbox2.pending()[0].key,'claude-cli:'+firstCli);
assert.equal(inbox2.list().length,0);
put(firstLocal,{cliSessionId:firstCli},path.join(home2,'Claude-3p','claude-code-sessions','one','two'));
assert.equal(inbox2.list()[0].key,'claude:'+firstLocal);
const lateCli=id(),lateId=id(),lateQueue=inbox(root,[root]);
const first=handle('claude',{...event,session_id:lateCli},opt);
assert.equal(first.decision,'block');assert.match(first.reason,/写入会话标识/);
handle('claude',{...event,session_id:lateCli},opt);
assert.equal(lateQueue.pending().length,1);assert.equal(lateQueue.list().length,0);
assert.throws(()=>lateQueue.publish('claude-cli:'+lateCli));
assert.equal(lateQueue.consume(lateQueue.pending()[0].nonce,'claude:'+lateId),false);
put(lateId,{cliSessionId:lateCli});
const resolved=lateQueue.list()[0];
assert.equal(resolved.key,'claude:'+lateId);
assert.equal(lateQueue.publish(resolved.key).nonce,resolved.nonce);
assert.equal(lateQueue.consume(resolved.nonce,resolved.key),true);
assert.equal(lateQueue.consume(resolved.nonce,resolved.key),false);
const nextCli=id(),nextLocal=id();
lateQueue.deferClaude(nextCli);put(nextLocal,{cliSessionId:nextCli});
const check=lateQueue.list()[0];
put(id(),{cliSessionId:nextCli});assert.equal(lateQueue.list().length,0);
assert.equal(lateQueue.consume(check.nonce,check.key),false);
const row=q.publish('claude:'+a);row.at-=3600000;
fs.writeFileSync(path.join(root,'inbox',row.nonce+'.json'),JSON.stringify(row));assert.equal(q.list().length,0);
for(const [provider,f] of Object.entries({agy:'.gemini/config/hooks.json',codex:'.codex/hooks.json',claude:'.claude/settings.json'})){
 const target=path.join(root,f);fs.mkdirSync(path.dirname(target),{recursive:true});
 const saved={other:1,hooks:{UserPromptSubmit:[{hooks:[{command:'old'}]}]}};
 fs.writeFileSync(target,JSON.stringify(saved));
 assert(setup(provider,true,root));assert(!setup(provider,true,root));assert(setup(provider,false,root));
 assert.deepEqual(JSON.parse(fs.readFileSync(target)),saved);
 fs.writeFileSync(target,'// invalid');assert.throws(()=>setup(provider,true,root));assert.equal(fs.readFileSync(target,'utf8'),'// invalid');
 const ordinary=spawnSync(process.execPath,['register-hook.cjs',provider],{input:JSON.stringify({prompt:'hello',lastUserInput:'hello'}),encoding:'utf8'});
 assert.equal(ordinary.status,0);assert.equal(ordinary.stdout,'')
}
console.log('PASS: Claude metadata, family, cycle, isolation, mapping, commands, queue and settings');
if(process.argv.includes('--local')){
 let pairs=0,children=0,mapped=0;
 const real=desktop();
 for(const app of ['Claude-3p','Claude']){
  const folder=path.join(process.env.LOCALAPPDATA,app,'claude-code-sessions');
  if(!fs.existsSync(folder))continue;
  for(const scope of fs.readdirSync(folder,{recursive:true}).filter(k=>k.split(path.sep).length===2)){
   const base=path.join(folder,scope);if(!fs.lstatSync(base).isDirectory())continue;
   const records=fs.readdirSync(base).filter(k=>/^local_[\da-f-]{36}\.json$/.test(k)).map(k=>JSON.parse(fs.readFileSync(path.join(base,k),'utf8'))).filter(r=>!r.isArchived);
   for(const o of records){
    const parent=records.find(i=>i.sessionId===o.forkedFromSessionId);
    if(!parent||o.lineageDetached)continue;
    const p=parent.sessionId.slice(6),c=o.sessionId.slice(6);
    const isPair=l=>l.parent==='claude:'+p&&l.child==='claude:'+c;
    if(!real.relatives(p).links.some(isPair)||!real.relatives(c).links.some(isPair))throw Error('real edge mismatch');
    if(o.cliSessionId&&real.lookupCli(o.cliSessionId)===c)mapped++;
    pairs++;
    const expected=records.filter(i=>i.forkedFromSessionId===o.forkedFromSessionId&&!i.lineageDetached).length;
    assert.equal(real.relatives(p).links.filter(l=>l.parent==='claude:'+p).length,expected);children=Math.max(children,expected)
   }
  }
 }
 assert.ok(pairs>0);assert.equal(pairs,mapped);
 console.log('Desktop local metadata PASS', {sessions:real.items.length,pairs,mapped,maxChildren:children})
}
