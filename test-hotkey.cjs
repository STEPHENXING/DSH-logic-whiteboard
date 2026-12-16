'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID:id}=require('node:crypto');
const {quickBoard,startKey,listenHook}=require('./hotkey.cjs');
const {handle}=require('./register-hook.cjs');
const {compileKey}=require('./install.cjs');
const {execFileSync}=require('node:child_process');
(async()=>{
 const {storage}=await import('./host.mjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'board-key-')),db=storage(dir);
 const item=(type,uuid=id())=>({type,key:type+':'+uuid,id:uuid,title:'同名会话'});
 const a=item('codex'),b=item('codex'),c=item('agy'),d=item('claude'),e=item('claude');
 d.parentId=e.id;
 const items=[a,b,c,d,e];
 let time=1000;
 const q=quickBoard(db,async()=>({items}),()=>time);
 const send=(key,token=id())=>new Promise(resolve=>{q.begin(token,resolve);q.identify(token,key)});
 assert.equal((await send(a.key)).code,'saved');
 const after=db.load().rev;
 assert.equal((await send(a.key)).code,'existing');assert.equal(db.load().rev,after);
 const token=id();let last;
 q.begin(token,r=>last=r);time+=5000;await q.identify(token,b.key);assert.equal(last.code,'expired');
 await q.identify(token,b.key);assert.equal(db.load().rev,after);
 const topic=db.load().data;topic.boards.push({name:'第二个',nodes:[],log:[]});topic.index=1;
 q.begin(id(),r=>last=r);assert.equal((await send(b.key)).code,'busy');q.close();
 q.begin(token,r=>last=r);db.save(topic,after);await q.identify(token,b.key);assert.equal(last.code,'expired');
 assert.equal((await send('agy:'+id())).code,'missing');items.push(c);
 assert.equal((await send(c.key)).code,'missing');items.pop();
 const start=db.load().rev;
 for(const i of [c,d,e])assert.equal((await send(i.key)).code,'saved');
 assert.deepEqual(q.sync(start).items,[c,d,e]);
 const nodes=db.load().data.boards[1].nodes;
 assert.equal(nodes[1].parent,e.key);assert.deepEqual(nodes[1].nativeParents,[e.key]);
 const end=listenHook(q,dir);
 try{
  for(let i=0;i<100&&!fs.existsSync(path.join(dir,'quick-host.id'));i++)await new Promise(r=>setTimeout(r,15));
  const event={prompt:'登记白板',session_id:b.id,hook_event_name:'UserPromptSubmit'};
  assert.equal(handle('codex',{...event,prompt:'解释登记白板'},{base:dir}),undefined);
  assert.equal(handle('codex',{...event,agent_type:'explorer'},{base:dir}).decision,'block');
  const r=await handle('codex',event,{base:dir});assert.equal(r.decision,'block');assert.match(r.reason,/已登记/);
  assert.equal(db.load().data.boards[1].nodes.at(-1).key,b.key)
 }finally{end()}
 fs.copyFileSync('Hotkey.cs',path.join(dir,'Hotkey.cs'));
 const tests=path.join(dir,'Routes.cs');
 fs.writeFileSync(tests,'class Tests{static int Main(){string id="'+id()+'";'+
  [['agy','http://127.0.0.1:6000/c/'],['claude','app://localhost/epitaxy/local_'],['codex','app://-/local/']].map(([k,u])=>
   'if(BoardKey.Key("'+k+'","'+u+'"+id)!="'+k+':"+id)return 1;if(BoardKey.Key("'+k+'","'+u+'"+id+"/other")!=null)return 2;').join('')+
   'if(BoardKey.Key("agy","http://example.org/c/"+id)!=null)return 3;return 0;}}');
 compileKey(dir,['/main:Tests',tests]);execFileSync(path.join(dir,'Hotkey.exe'),[],{windowsHide:true});
 console.log('PASS direct, native IDs, missing/ambiguous, stale, replay, busy, topic drift, sync, Claude family, Codex short hook + pipe, route rules')
})().catch(e=>{console.error(e);process.exitCode=1})
