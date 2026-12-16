'use strict';
const {DatabaseSync}=require('node:sqlite'),{randomUUID:id}=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{PassThrough}=require('node:stream'),{EventEmitter}=require('node:events');
const {quickBoard,startKey}=require('./hotkey.cjs'),{compileKey}=require('./install.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'codex-route-'));
 const db=new DatabaseSync(path.join(dir,'.codex-global-state.sqlite'));
 db.exec('create table settings(scope text,key text,value text,primary key(scope,key))');
 const a='a'.repeat(64),b='b'.repeat(64),one=id(),two=id();
 const put=(scope,key,value)=>db.prepare('insert or replace into settings values(?,?,?)').run(scope,key,JSON.stringify(value));
 const owner=o=>put('global','electron-renderer-content-owner',o);
 const page=(o,t)=>put('electron-owner-atoms:'+o,'desktop-last-route-v1',t);
 const threads=new DatabaseSync(path.join(dir,'state_5.sqlite'));
 threads.exec('create table threads(id text,title text,name text,source text,thread_source text,attached_thread_parent_id text,archived integer,updated_at_ms integer)');
 const add=(i,t)=>threads.prepare("insert into threads values(?,?,null,null,null,null,0,0)").run(i,t);
 add(one,'First');add(two,'Second');
 function read(){return JSON.parse(execFileSync(process.execPath,['--no-warnings','worker.cjs','codexRoute'],{env:{...process.env,CODEX_HOME:dir},windowsHide:true}))}
 owner(a);page(b,'/local/'+two);assert.equal(read().error,'route');
 for(const unsafe of ['/local/'+one+'?hostId=remote','/local/'+one+'/more','/settings','/local/'+one+'#preview',{route:'/local/'+one,hostId:'remote'}]){
  page(a,unsafe);assert.equal(read().error,'route')
 }
 page(a,{route:'/local/'+one,row:{sidebarThreadLocationId:'example'}});assert.equal(read().item.id,one);
 owner(b);assert.equal(read().item.id,two);owner(a);
 const dup=id();add(dup,' First  ');assert.equal(read().error,'duplicate');
 threads.prepare('update threads set archived=1 where id=?').run(dup);
 assert.equal(read().item.id,one);
 const flag=threads.prepare('update threads set thread_source=? where id=?');
 flag.run('subagent',one);assert.equal(read().error,'route');flag.run(null,one);
 const {storage}=await import('./host.mjs'),store=storage(dir);
 let now=0;
 const q=quickBoard(store,async action=>action==='codexRoute'?read():{items:[{id:two,type:'codex',key:'codex:'+two,title:'Second'}]},()=>now);
 const fake=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough()});
 const responses=[];fake.stdin.on('data',s=>responses.push(s.toString().trim().split(' ')));
 const write=s=>fake.stdout.write(s+'\n');
 const tick=()=>new Promise(r=>setImmediate(r));
 const stop=startKey(q,dir,'unused',()=>{},()=>fake);
 try{
  await tick();let token=id();
  const begin=()=>{token=id();write('BEGIN '+token+' codex')};
  const fallback=async()=>{begin();write('FALLBACK '+token);await tick()};
  const confirm=async()=>{write('CONFIRM '+token);await tick()};
  await fallback();assert.deepEqual(responses.at(-1),['VERIFY',token,Buffer.from('First').toString('base64')]);
  owner(b);await confirm();assert.equal(responses.at(-1)[2],'expired');owner(a);
  await fallback();page(a,'/local/'+two);await confirm();assert.equal(responses.at(-1)[2],'expired');page(a,'/local/'+one);
  await fallback();now+=8100;await confirm();assert.equal(responses.at(-1)[2],'expired');assert.equal(store.load().data,null);
  begin();await confirm();write('KEY '+token+' codex:'+two);await tick();
  assert.equal(store.load().data.boards[0].nodes[0].key,'codex:'+two);
  await fallback();write('BEGIN '+id()+' codex');await tick();assert.equal(responses.at(-1)[2],'busy');
  await confirm();assert.equal(responses.at(-1)[2],'saved');
  const rev=store.load().rev;await confirm();assert.equal(store.load().rev,rev);
  assert.equal(store.load().data.boards[0].nodes[1].key,'codex:'+one)
 }finally{stop();db.close();threads.close()}
 fs.copyFileSync('Hotkey.cs',path.join(dir,'Hotkey.cs'));
 const tests=path.join(dir,'Tests.cs');
 fs.writeFileSync(tests,[
 'using System;using System.Windows.Forms;using System.Threading;class Tests{',
 '[STAThread] static int Main(){string[] parts;string text;',
 'if(!BoardKey.SameTitle("ChatGPT - 示例","示例")||BoardKey.SameTitle("示例二","示例"))return 1;',
 'if(!BoardKey.CurrentPage("current=page;")||BoardKey.CurrentPage("current=false")||!BoardKey.DialogRole("alertdialog"))return 2;',
 'if(!BoardKey.Frame("VERIFY '+id()+' Rmlyc3Q=",out parts,out text)||text!="First")return 3;',
 'if(BoardKey.Frame("VERIFY '+id()+' ===",out parts,out text))return 4;',
 'using(var f=new Form()){f.Text="Board verification";f.ShowInTaskbar=false;var h=f.Handle;var ui=BoardKey.AutomationClient();',
 'var n=ui.FromHandle(h);if((string)n.Get(30005)!=f.Text)return 5;n.Get(30101);n.Get(30102);n.Get(30174);n.Get(30157);',
 'var c=ui.Either(ui.Match(30101,"dialog"),ui.Match(30174,true));if(n.Find(4,c).Count()<0||!ui.Equal(n,n))return 6;',
 '}return 0;}}'
 ].join('\n'));
 compileKey(dir,['/main:Tests',tests]);
 execFileSync(path.join(dir,'Hotkey.exe'),[],{timeout:10000,windowsHide:true});
 console.log('PASS Codex worker, owners, route changes, remote rejection, duplicate names, protocol, expiry, WinForms UIA COM')
})().catch(e=>{console.error(e);process.exitCode=1})
