import {describe} from './git.mjs';
import {traceService} from './trace.mjs';
import {bridge} from './bridge.mjs';
import {validExtras,validAnswer,validJob,jobManager} from './synthesis.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile);
const env={...process.env,NODE_OPTIONS:'',NODE_PATH:''};
const base=path.join(os.homedir(),'.thread-board');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
import quick from './hotkey.cjs';
import runtime from './runtime.cjs';
import registration from './inbox.cjs';
let node;
async function worker(...args){
 const {stdout}=await run(node??=runtime.nodePath(),[path.join(import.meta.dirname,'worker.cjs'),...args],{env,windowsHide:true,maxBuffer:8*1024*1024,timeout:15000});
 return JSON.parse(stdout)
}
function valid(data){
 if(!Array.isArray(data?.boards)||!Number.isInteger(data.index)||!data.boards[data.index])return false;
 return data.boards.every(b=>{
  if(typeof b?.name!=='string'||!Array.isArray(b.nodes)||!Array.isArray(b.log)||b.nodes.length>2000)return false;
  const parents=new Map();
  for(const n of b.nodes){
   if(!/^(codex|agy|dsh|claude|orca|merge):[a-zA-Z0-9_.:-]{1,180}$/.test(n?.key)||parents.has(n.key)||typeof n.parent!=='string'||![n.x,n.y].every(x=>Number.isFinite(x)&&Math.abs(x)<1e7))return false;
   if(n.key.startsWith('merge:')&&(!Array.isArray(n.sources)||n.sources.length<1||!n.sources.every(s=>typeof s?.key==='string'&&typeof s.title==='string')))return false;
   if((n.key.startsWith('claude:')||n.key.startsWith('orca:'))&&!registration.validKey(n.key))return false;
   if(n.nativeParents!==undefined&&(!Array.isArray(n.nativeParents)||n.nativeParents.length>2000||!n.nativeParents.every(k=>typeof k==='string'&&k!==n.key&&k.startsWith(n.key.split(':')[0]+':')&&/^(codex|dsh|agy|claude|orca):[\w.:-]{1,180}$/.test(k))))return false;
   if(n.branchJob!==undefined&&(!uuid.test(n.branchJob)||typeof n.branchJob!=='string'||!(/^(codex|dsh):/.test(n.key)||n.key.startsWith('agy:')&&uuid.test(n.key.slice(4)))))return false;
   if(n.branchError!==undefined&&(!n.branchJob||typeof n.branchError!=='string'||n.branchError.length>240))return false;
   if(n.note!==undefined&&(typeof n.note!=='string'||n.note.length>4000))return false;
   if(n.noteFrame!==undefined){
    const f=n.noteFrame;
    if(typeof f?.color!=='string'||!/^#[a-f0-9]{6}$/i.test(f.color)||!Number.isInteger(f.size)||f.size<10||f.size>96||
     ![f.left,f.right,f.bottom,f.top].every((v,i)=>Number.isInteger(v)&&v>=(i===3?0:7)&&v<=4096))return false
   }
   if(n.jenkins!==undefined&&(!Array.isArray(n.jenkins)||n.jenkins.length>30||!n.jenkins.every(j=>
    typeof j?.name==='string'&&/^[\p{L}\p{N}_.() /-]{1,120}$/u.test(j.name)&&j.name.trim()&&!j.name.includes('//')&&
    typeof j.number==='string'&&/^\d{1,12}$/.test(j.number)&&['未知','构建中','成功','失败','不稳定','已中止'].includes(j.status))))return false;
   if(n.key.startsWith('merge:')){
    if(n.pendingJob?.kind==='branch'||(n.sources.length<2&&(n.stage==='confirmed'||(n.pendingJob&&n.pendingJob.kind!=='extract'))))return false;
    if(!validExtras(n)||!validAnswer({advice:n.advice??'',results:n.results})||typeof n.title!=='string'||n.title.length>180||
     n.sources.some(s=>typeof s.text!=='string'||s.text.length>16000)||
     (n.stage!==undefined&&!['draft','review','confirmed','supplement'].includes(n.stage))||
     (n.pendingJob!=null&&!validJob(n.pendingJob))||(n.generationError!==undefined&&(typeof n.generationError!=='string'||n.generationError.length>240))||
     [n.candidate,n.prevConfirmed].some(x=>x!=null&&!validAnswer(x)))return false;
   }else if(n.sources||(n.pendingJob!=null&&(!/^(codex|dsh|agy):/.test(n.key)||n.pendingJob.kind!=='branch'||!validJob(n.pendingJob)))||
     (n.generationError!==undefined&&(typeof n.generationError!=='string'||n.generationError.length>240)))return false;
   parents.set(n.key,n.parent)
  }
  for(const k of parents.keys()){
   let p=k,limit=parents.size;
   while(p){if(--limit<0||!parents.has(p))return false;p=parents.get(p)}
  }
  return true
 })
}
export function storage(dir=base){
 const orcaFile=path.join(dir,'dsh-boards-orca-v1.json'),v3Legacy=path.join(dir,'dsh-boards-v3.json'),v2=path.join(dir,'dsh-boards-v2.json'),v1=path.join(dir,'dsh-boards.json'),legacy=path.join(dir,'boards.json');
 const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
 function load(){
  const file=fs.existsSync(orcaFile)?orcaFile:fs.existsSync(v3Legacy)?v3Legacy:fs.existsSync(v2)?v2:v1;
  const r=fs.existsSync(file)?read(file):{rev:'',data:fs.existsSync(legacy)?read(legacy).data:null};
  if(r.data!=null&&!valid(r.data))throw Error('bad data');
  return r
 }
 function save(data,rev){
  if(!valid(data)||JSON.stringify(data).length>1500000)return {event:'failed',text:'白板结构有误或过大，请导出备份。'};
  fs.mkdirSync(dir,{recursive:true});
  const lock=v1+'.lock';let fd;
  try{
   fd=fs.openSync(lock,'wx');
   if(load().rev!==rev)return {event:'failed',text:'另一窗口已修改白板，请先导出，再重新打开。'};
   const hasOrca=data.boards.some(b=>b.nodes.some(n=>n.key.startsWith('orca:')));
   const hasClaude=data.boards.some(b=>b.nodes.some(n=>n.key.startsWith('claude:')));
   const hadOrca=fs.existsSync(orcaFile);
   const useOrca=hadOrca||fs.existsSync(v3Legacy)||hasOrca;
   const file=useOrca?orcaFile:fs.existsSync(v2)||hasClaude?v2:v1;
   const next=randomUUID(),tmp=file+'.'+next;
   fs.writeFileSync(tmp,JSON.stringify({rev:next,data}),{flag:'wx',mode:0o600});
   fs.renameSync(tmp,file);
   return {event:'saved',rev:next,...(useOrca&&!hadOrca?{upgraded:'orca-v1'}:{})}
  }finally{if(fd!==undefined){fs.closeSync(fd);fs.unlinkSync(lock)}}
 }
 const receipts=path.join(dir,'branch-receipts');
 const ttl=7*86400000;
 function remember(j,key){
  if(!validJob(j)||j.kind!=='branch'||!key.startsWith(j.target+':'))throw Error('无效的分支回执');
  fs.mkdirSync(receipts,{recursive:true});
  const dest=path.join(receipts,j.id+'.json'),tmp=dest+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify({id:j.id,hash:j.hash,key,at:Date.now()}),{flag:'wx',mode:0o600});
  fs.renameSync(tmp,dest);
  try{
   for(const name of fs.readdirSync(receipts)){
    if(!name.endsWith('.json')||!uuid.test(name.slice(0,-5)))continue;
    const f=path.join(receipts,name);
    if(Date.now()-fs.statSync(f).mtimeMs>ttl)fs.unlinkSync(f)
   }
  }catch{}
 }
 function recall(j){
  if(!validJob(j)||j.kind!=='branch')return;
  const file=path.join(receipts,j.id+'.json');
  if(!fs.existsSync(file))return;
  const r=read(file);
  if(r.id!==j.id||r.hash!==j.hash||!Number.isFinite(r.at)||!r.key?.startsWith(j.target+':')||
     !/^(codex|dsh|agy):[\w.:-]{1,180}$/.test(r.key)||(j.target!=='dsh'&&!uuid.test(r.key.slice(j.target.length+1))))
   throw Error('无法匹配分支回执');
  if(Date.now()-r.at<=ttl)return r.key
 }
 return {load,save,dir,remember,recall}
}
// An ordinary DSH fork may omit parentSession. The last inherited cut
// identifies the exact source prefix, including any older fork markers.
function eventIndex(log,header){
 if(log?.session?.id!==header.id||!Array.isArray(log.events))throw Error('unavailable');
 const cut=log.inheritedEventCount,events=log.events;
 const marker=events[cut];
 const tagged=header.isSeeded&&Number.isSafeInteger(cut)&&cut>0&&marker?.type==='session/end-seed'&&marker.data?.inherited===true;
 const hash=createHash('sha256'),prefix=[];
 let identified=false;
 for(const e of events){
  if(e.seq!==prefix.length||!Number.isSafeInteger(e.time)||typeof e.type!=='string')throw Error('invalid event sequence');
  const messageId=e.type==='user/message'?e.data?.id:e.type==='assistant/message'?e.data?.message?.id:undefined;
  if(typeof messageId==='string'&&messageId.length>=16)identified=true;
  hash.update(JSON.stringify([e.seq,e.type,e.time,messageId,e.type==='session/end-seed'&&e.data?.inherited===true]));
  prefix.push(identified?hash.copy().digest('base64'):null)
 }
 return {header,prefix,cut:tagged?cut:0}
}
async function dshRelations(key,records,readSession){
 const links=[],headers=new Map();
 for(const {header:h} of records){
  if(!h?.id)continue;
  headers.set(h.id,h);
  if(!h.parentSession||h.parentSession===h.id)continue;
  const parent='dsh:'+h.parentSession,child='dsh:'+h.id;
  if(key===parent||key===child)links.push({parent,child,kind:'native'})
 }
 const anchor=headers.get(key.slice(4));
 if(!anchor||!readSession)return {links};
 const forks=[...headers.values()].filter(h=>h.isSeeded&&!h.parentSession&&h.createdAt>=anchor.createdAt);
 if(!forks.length)return {links};
 const index=new Map(),failed=[];
 async function fetchIndex(h){
  if(index.has(h.id))return index.get(h.id);
  let x;
  try{x=eventIndex(await readSession(h.id),h)}catch{failed.push(h)}
  index.set(h.id,x);return x
 }
 const selected=await fetchIndex(anchor);
 if(!selected)return {links,incomplete:true};
 const related=[];
 for(const h of forks){
  const child=await fetchIndex(h);
  if(!child?.cut)continue;
  const digest=child.prefix[child.cut-1];
  if(!digest||h.id!==anchor.id&&selected.prefix[child.cut-1]!==digest)continue;
  related.push({h,cut:child.cut,digest})
 }
 let ambiguous=0;
 for(const {h,cut,digest} of related){
  const matches=[];
  for(const candidate of headers.values()){
   if(candidate.id===h.id||!(candidate.createdAt<h.createdAt))continue;
   const src=await fetchIndex(candidate);
   if(src?.prefix[cut-1]===digest)matches.push(candidate.id);
   if(matches.length>1)break
  }
  if(matches.length>1){ambiguous++;continue}
  if(matches.length!==1||failed.some(x=>x.createdAt<h.createdAt))continue;
  const parent='dsh:'+matches[0],child='dsh:'+h.id;
  if(key===parent||key===child)links.push({parent,child,kind:'seed'})
 }
 return {links,ambiguous,incomplete:failed.length>0}
}
export function createHandler(store=storage(),query=worker,options={}){
 const inbox=registration.inbox(store.dir||base);
 const shortcut=options.shortcut;
 const items=new Map(),orcaMeta=new Map();
 function sanitizeItem(i){
  if(i?.type!=='orca')return i;
  return {
   id:i.id,key:i.key,type:'orca',group:'orca',mode:i.mode,title:i.title,date:i.date||0,
   folder:i.folder||'',workspace:i.workspace||'',repo:i.repo||'',agent:i.agent||'',orcaKind:i.orcaKind||'',
   ...(i.ambiguous?{ambiguous:true}:{})
  }
 }
 function ingestItem(i){
  if(!i||!uuid.test(i.id)||i.key!==i.type+':'+i.id)return null;
  if(i.type==='orca'){
   orcaMeta.set(i.key,{
    orcaDir:typeof i.orcaDir==='string'?i.orcaDir:'',orcaDesktop:!!i.orcaDesktop,
    orcaKind:i.orcaKind||'',ambiguous:!!i.ambiguous,title:i.title||''
   });
   const pub=sanitizeItem(i);
   items.set(pub.key,pub);
   return pub
  }
  items.set(i.key,i);
  return i
 }
 const bridgeQuery=(...args)=>{
  if(args[0]==='detail'&&args[1]==='orca'){
   const meta=orcaMeta.get('orca:'+args[2]);
   if(!meta||meta.ambiguous||!meta.orcaDir)return Promise.resolve({dirs:[]});
   return query('detail','orca',args[2],meta.orcaDir)
  }
  return query(...args)
 };
 const driver=bridge(options,bridgeQuery,items);
 const jobs=jobManager(store,driver.execute);
 const trace=traceService(store.dir||base,async key=>{
  if(key.startsWith('dsh:')){
   const records=await options.sessions?.(),h=records?.find(r=>r.header?.id===key.slice(4))?.header;
   return h?{dirs:h.cwd?[h.cwd]:[]}:null
  }
  const i=items.get(key);
  if(!i)return null;
  if(i.type==='orca'){
   const meta=orcaMeta.get(key);
   if(!meta||meta.ambiguous||!meta.orcaDir)return {dirs:[]};
   return query('detail','orca',i.id,meta.orcaDir)
  }
  return query('detail',i.type,i.id)
 });
 const otherLive={key:'',at:0,statuses:{}};
 const orcaLive={at:0,backoffUntil:0,inflight:null,inflightKey:'',cacheKey:'',statuses:{}};
 async function fetchOrcaLive(orcaKeys,orcaDirs){
  if(!orcaKeys.length||Date.now()<orcaLive.backoffUntil)return {};
  const cacheKey=orcaKeys.slice().sort().join(',')+'|'+orcaDirs.join(';');
  if(orcaLive.cacheKey===cacheKey&&Date.now()-orcaLive.at<4500)return orcaLive.statuses;
  if(orcaLive.inflight&&orcaLive.inflightKey===cacheKey)return orcaLive.inflight;
  const p=(async()=>{
   try{
    const r=await query('liveStatus',JSON.stringify(orcaKeys),JSON.stringify(orcaDirs));
    const out=r?.statuses&&typeof r.statuses==='object'?r.statuses:{};
    orcaLive.at=Date.now();orcaLive.cacheKey=cacheKey;orcaLive.statuses=out;orcaLive.backoffUntil=0;
    return out
   }catch{
    orcaLive.backoffUntil=Date.now()+15000;
    return {}
   }finally{if(orcaLive.inflight===p){orcaLive.inflight=null;orcaLive.inflightKey=''}}
  })();
  orcaLive.inflight=p;orcaLive.inflightKey=cacheKey;
  return p
 }
 const tip=text=>({event:'tip',text});
 async function action(m){
  if(m.action==='shortcutSync'){
   const sync=shortcut?.sync(m.rev)||{};
   const clean=sync.items?sync.items.map(i=>ingestItem(i)||sanitizeItem(i)):undefined;
   return clean?{...sync,items:clean}:sync
  }
  if(m.action==='inbox')return {pending:inbox.list()[0]};
  if(m.action==='dismissRegistration')return {removed:inbox.consume(m.nonce,m.key)};
  if(m.action==='register'){
   if(!registration.validKey(m.key)&&!/^dsh:[\w.:-]{1,180}$/.test(m.key))return tip('会话标识无效');
   if(registration.validKey(m.key)){
    const matches=(await query('list',m.key.startsWith('orca:')?'':'noorca')).items.filter(i=>i.key===m.key&&!i.aux);
    if(matches.length!==1)return tip('会话不在当前索引中，请重新登记。');
    ingestItem(matches[0])
   }
   if(m.rev!==store.load().rev)return tip('另一窗口已修改白板，请重新打开。');
   if(!m.locate&&(!valid(m.data)||!m.data.boards[m.data.index].nodes.some(n=>n.key===m.key)))return tip('登记内容无效。');
   if(m.nonce&&!inbox.consume(m.nonce,m.key))return tip('登记请求已处理或已过期，请重新登记。');
   if(m.locate)return {event:'located'};
   try{
    const result=store.save(m.data,m.rev);
    if(m.nonce&&result.event!=='saved')inbox.publish(m.key);
    return result
   }catch(e){
    if(m.nonce)inbox.publish(m.key);
    throw e
   }
  }
  if(m.action==='gitTrace')return trace(m);
  if(m.action==='gitHints'){
   const i=items.get(m.key);
   if(i?.type!=='codex')return {error:'只支持已索引的 Codex 会话。'};
   const r=await query('gitHints',i.id);
   return r.hints?{hints:r.hints,partial:r.partial}:{error:'日志不可用，仍可手动关联。'}
  }
  if(m.action==='ready'||m.action==='reload'){
   const c=await query('list');
   items.clear();orcaMeta.clear();
   const cleanItems=(c.items||[]).map(i=>i?.type==='orca'?(ingestItem(i)||sanitizeItem(i)):(ingestItem(i),i));
   const r=m.action==='ready'?store.load():null;
   return {event:'load',...c,items:cleanItems,saved:r?.data,rev:r?.rev}
  }
  if(m.action==='liveStatus'){
   const keys=[...new Set((Array.isArray(m.keys)?m.keys:[]).filter(k=>typeof k==='string'&&/^(agy|codex|orca):[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(k)).slice(0,200))];
   if(!keys.length)return {statuses:{}};
   const otherKeys=[],orcaKeys=[],orcaDirs=new Set();
   for(const k of keys){
    if(k.startsWith('orca:')){
     const meta=orcaMeta.get(k);
     if(meta&&!meta.ambiguous&&meta.orcaDir){orcaKeys.push(k);orcaDirs.add(meta.orcaDir)}
    }else otherKeys.push(k)
   }
   const statuses={};
   if(otherKeys.length){
    const ck=otherKeys.slice().sort().join(',');
    if(otherLive.key===ck&&Date.now()-otherLive.at<5000){
     Object.assign(statuses,otherLive.statuses)
    }else{
     try{
      const r=await query('liveStatus',JSON.stringify(otherKeys));
      const out=r?.statuses&&typeof r.statuses==='object'?r.statuses:{};
      otherLive.key=ck;otherLive.at=Date.now();otherLive.statuses=out;
      Object.assign(statuses,out)
     }catch{}
    }
   }
   if(orcaKeys.length){
    Object.assign(statuses,await fetchOrcaLive(orcaKeys,[...orcaDirs].slice(0,8)))
   }
   return {statuses}
  }
  if(m.action==='relatives'){
   const key=m.key;
   if(typeof key!=='string'||!/^(dsh|codex|agy|claude|orca):[\w.:-]{1,180}$/.test(key))return tip('会话 ID 无效');
   if(key.startsWith('orca:'))return {links:[],items:items.has(key)?[items.get(key)]:[]};
   if(key.startsWith('dsh:')){
    const records=await options.sessions?.();
    if(!Array.isArray(records))return tip('DSH 会话索引暂时不可用，请稍后重试。');
    return dshRelations(key,records,options.readSession)
   }
   const [type,id]=key.split(':');
   if(!uuid.test(id)||key!==type+':'+id)return tip('会话 ID 无效');
   const r=await query('relatives',type,id);
   for(const i of r.items)if(i.type===type&&uuid.test(i.id)&&i.key===type+':'+i.id)items.set(i.key,i);
   return r
  }
  if(m.action==='agBaseline')return driver.baseline(m.key);
  if(m.action==='destinations'&&Array.isArray(m.keys))return driver.destinations(m.keys);
  if(m.action==='save')return store.save(m.data,m.rev);
  if(['synthesizeStart','synthesizeStatus','synthesizeStop'].includes(m.action))return jobs.action(m);
  if(m.action==='detail'&&/^dsh:[a-zA-Z0-9_.:-]{1,180}$/.test(m.key)){
   try{const records=await options.sessions?.();
    const cwd=records?.find(r=>r.header?.id===m.key.slice(4))?.header?.cwd;
    return describe({dirs:cwd?[cwd]:[]})
   }catch{return describe({})}
  }
  let i=items.get(m.key);
  if(!i&&m.action==='open'&&m.key?.startsWith('codex:')&&uuid.test(m.key.slice(6))&&
    store.load().data?.boards.some(b=>b.nodes.some(n=>n.key===m.key&&n.branchJob)))i={type:'codex',id:m.key.slice(6)};
  if(!i&&m.action==='open'&&m.key?.startsWith('agy:')&&uuid.test(m.key.slice(4))){
   const n=store.load().data?.boards.flatMap(b=>b.nodes).find(n=>n.key===m.key&&n.branchJob);
   if(n)i={type:'agy',id:m.key.slice(4),title:n.title}
  }
  if(!i)return tip('未找到该会话，请刷新索引。');
  if(m.action==='excerpt'&&i.type==='codex')return query('excerpt',i.id);
  if(m.action==='excerpt'&&i.type==='orca'){
   const meta=orcaMeta.get(m.key);
   if(!meta||meta.ambiguous||!meta.orcaDir)return {reason:'该 Orca 会话来源不唯一或未定位，请手动摘录'};
   return query('orcaExcerpt',i.id,meta.orcaDir)
  }
  if(m.action==='detail'&&i.type==='orca'){
   const meta=orcaMeta.get(m.key);
   if(!meta||meta.ambiguous||!meta.orcaDir)return describe({});
   return describe(await query('detail',i.type,i.id,meta.orcaDir))
  }
  if(m.action==='detail')return describe(await query('detail',i.type,i.id));
  if(m.action!=='open')return tip('不支持的操作');
  if(i.type==='orca'){
   const meta=orcaMeta.get(m.key);
   if(!meta||meta.ambiguous||!meta.orcaDir)return {event:'find',type:'orca-headless',title:i.title,id:i.id,focused:false};
   return await query('orcaOpen',i.id,meta.orcaDir,JSON.stringify({title:i.title}))
  }
  const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const opts={windowsHide:true,timeout:7000,env};
  if(i.type==='codex'){
   await run(ps,['-NoProfile','-NonInteractive','-Command',"Start-Process -FilePath 'codex://threads/"+i.id+"' -ErrorAction Stop"],opts);
   return tip('已请求 Codex 打开会话')
  }
  if(i.type==='claude')return {event:'find',type:'claude',title:i.title,id:i.id};
  if(i.type==='agy'){
   const res=await run(ps,['-NoProfile','-NonInteractive','-File',path.join(import.meta.dirname,'antigravity.ps1'),'-ConversationId',i.id],opts).catch(()=>null);
   if(res?.stdout.includes('matched'))return tip('已请求 Antigravity 打开会话');
   return {event:'find',title:i.title,id:i.id}
  }
  return tip('未知来源')
 }
 const handler=async req=>{
  if(req.method!=='POST'||req.headers.get('content-type')!=='application/json')return new Response(null,{status:415});
  try{
   const raw=await req.text();
   if(raw.length>1600000)return new Response(null,{status:413});
   return Response.json(await action(JSON.parse(raw)),{headers:{'cache-control':'no-store'}})
  }catch{return Response.json({event:'failed',text:'操作未完成，请检查会话索引、客户端或本地白板文件。'})}
 }
 handler.dispose=jobs.dispose;return handler
}
export const inject=['connection'];
export function apply(ctx){
 const store=storage(),shortcut=quick.quickBoard(store,worker);
 const handler=createHandler(store,worker,{shortcut,readSession:id=>ctx.get('sessionQuery')?.readSession(id),controller:()=>ctx.get('sessionController'),workspace:()=>ctx.get('workspaceRegistry'),sessions:()=>ctx.get('sessionQuery')?.listSessions()});
 ctx.effect(()=>{
  const remove=ctx.connection.fetch.register({path:'/api/tarobird/board',methods:['POST'],requestBody:'buffered',fetch:handler});
  const stop=process.platform==='win32'?quick.startKey(shortcut,store.dir):()=>{};
  return ()=>{stop();handler.dispose();return remove()}
 },'tarobird.board')
}
