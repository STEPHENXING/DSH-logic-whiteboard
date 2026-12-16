'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const runtime=require('./runtime.cjs');

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const termHandle=/^term_[0-9a-f-]+$/i;

function isRegularFile(p){
 try{
  const st=fs.lstatSync(p,{throwIfNoEntry:false});
  return !!(st&&st.isFile()&&!st.isSymbolicLink())
 }catch{return false}
}
function isTrustedLocalDir(p){
 if(typeof p!=='string'||!/^[a-z]:\\/i.test(p))return false;
 try{
  const resolved=path.resolve(p),root=path.parse(resolved).root;
  let cur=resolved;
  for(;;){
   const st=fs.lstatSync(cur,{throwIfNoEntry:false});
   if(!st||!st.isDirectory()||st.isSymbolicLink())return false;
   if(cur.toLowerCase()===root.toLowerCase())break;
   const parent=path.dirname(cur);
   if(parent===cur)break;
   cur=parent
  }
  return true
 }catch{return false}
}
// A home directory or drive root is a folder context, not a project. Never offer it as a
// Git/branch/research target, where agents may inherit broad host permissions.
function isBroadDir(p){
 const low=path.resolve(p).toLowerCase().replace(/\\+$/,'');
 const home=path.resolve(os.homedir()).toLowerCase().replace(/\\+$/,'');
 const root=path.parse(path.resolve(p)).root.toLowerCase().replace(/\\+$/,'');
 return low===home||low===root||low===path.dirname(home)
}
function extractWorktreePath(worktreeId){
 if(typeof worktreeId!=='string')return '';
 const sep=worktreeId.indexOf('::');
 if(sep<0)return '';
 let raw=worktreeId.slice(sep+2).trim();
 if(!raw)return '';
 if(process.platform==='win32')raw=raw.replace(/\//g,'\\');
 if(!isTrustedLocalDir(raw)||isBroadDir(raw))return '';
 return path.resolve(raw)
}
function orcaPath(){
 const local=process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local');
 const candidates=[
  path.join(local,'Programs','orca','resources','bin','orca.exe'),
  ...(process.env.PATH||'').split(';').filter(x=>/^[a-z]:\\/i.test(x)).map(x=>path.join(x,'orca.exe'))
 ];
 return candidates.find(isRegularFile)||''
}
function trustedOrcaRoots(exe){
 const local=process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local');
 const roots=[path.join(local,'Programs','orca'),path.join(local,'Orca')];
 if(exe){
  const norm=path.resolve(exe);
  if(/\\resources\\bin\\orca\.exe$/i.test(norm))roots.push(path.resolve(path.dirname(norm),'..','..'))
 }
 return [...new Set(roots.map(r=>path.resolve(r).toLowerCase()))]
}
function isTrustedOrcaExe(exePath,roots){
 if(typeof exePath!=='string'||!/\\orca\.exe$/i.test(exePath)||!isRegularFile(exePath))return false;
 const low=path.resolve(exePath).toLowerCase();
 return roots.some(r=>low.startsWith(r+path.sep))
}
function defaultDir(){
 return path.resolve(path.join(process.env.APPDATA||path.join(os.homedir(),'AppData','Roaming'),'orca'))
}
function cleanEnv(dir,isDesktop){
 const env={};
 for(const [k,v] of Object.entries(process.env))if(!/^ORCA/i.test(k)&&v!==undefined)env[k]=v;
 if(!isDesktop&&dir){
  env.ORCA_USER_DATA_PATH=dir;
  env.ORCA_DEV_USER_DATA_PATH=dir
 }
 return env
}
function runOrca(exe,dir,isDesktop,args,timeoutMs=4000){
 // `--environment local` targets this machine's default Orca runtime. It is not verified to
 // honour a custom user-data path, so a non-default profile could receive the desktop's
 // agents and make every session look duplicated. Non-default profiles use their own DB only.
 if(!isDesktop)return null;
 if(!exe||!isRegularFile(path.join(dir,'orca-runtime.json')))return null;
 try{
  const out=execFileSync(exe,[...args,'--environment','local'],{
   env:cleanEnv(dir,isDesktop),windowsHide:true,shell:false,
   timeout:Math.max(500,timeoutMs),encoding:'utf8',maxBuffer:8*1024*1024
  });
  return JSON.parse(out)
 }catch{return null}
}
function discoverProfiles(extraDirs=[],scanProcesses=false,deadline=Date.now()+6000){
 const desk=defaultDir(),deskKey=desk.toLowerCase();
 const seen=new Map(),exe=orcaPath(),roots=trustedOrcaRoots(exe);
 function add(raw,isDesk){
  if(typeof raw!=='string'||!raw.trim())return;
  const resolved=path.resolve(raw.trim()),key=process.platform==='win32'?resolved.toLowerCase():resolved;
  if(seen.has(key)||!isTrustedLocalDir(resolved))return;
  if(!isRegularFile(path.join(resolved,'agent-session-domain.db'))&&!isRegularFile(path.join(resolved,'orca-runtime.json')))return;
  seen.set(key,{dir:resolved,isDesktop:isDesk||key===deskKey})
 }
 add(desk,true);
 for(const d of extraDirs)add(d,false);
 if(process.env.BOARD_ORCA_DIRS){
  for(const d of process.env.BOARD_ORCA_DIRS.split(';'))add(d,false)
 }
 if(scanProcesses&&process.env.BOARD_ORCA_NO_SCAN!=='1'){
  try{
   const wait=Math.min(3000,Math.max(500,deadline-Date.now()));
   const cmd="[Console]::OutputEncoding=[Text.Encoding]::UTF8;Get-CimInstance Win32_Process -Filter \"Name='Orca.exe'\" | Where-Object { $_.ExecutablePath -and $_.CommandLine -match '--user-data-dir=' } | ForEach-Object { $_.ExecutablePath + [char]9 + $_.CommandLine };exit 0";
   const stdout=execFileSync(runtime.ps,['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:wait,encoding:'utf8'});
   for(const line of stdout.split(/\r?\n/)){
    const tab=line.indexOf('\t');
    if(tab<=0)continue;
    const procExe=line.slice(0,tab).trim(),cmdLine=line.slice(tab+1);
    if(!isTrustedOrcaExe(procExe,roots))continue;
    const m=/--user-data-dir=(?:"([^"]+)"|([^\s]+))/i.exec(cmdLine);
    if(m)add(m[1]||m[2],false)
   }
  }catch{}
 }
 return [...seen.values()]
}
function readDomainDb(dir,filterIds=null){
 const map=new Map(),file=path.join(dir,'agent-session-domain.db');
 if(!isRegularFile(file))return map;
 let db;
 try{
  db=new DatabaseSync(file,{readOnly:true});
  const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t=>t.name));
  if(!tables.has('agent_session_records'))return map;
  const hasChat=tables.has('journal_chat_state'),hasItems=tables.has('journal_items');
  const ids=Array.isArray(filterIds)?[...new Set(filterIds.filter(x=>uuid.test(x)).map(x=>x.toLowerCase()))]:null;
  if(ids&&!ids.length)return map;
  const where=ids?' WHERE r.session_id IN ('+ids.map(()=>'?').join(',')+')':'';
  const sql=hasChat
   ?'SELECT r.session_id,r.record_json,c.epoch,c.last_activity_at,c.derived_turn_item_id,c.last_sequence FROM agent_session_records r LEFT JOIN journal_chat_state c ON c.session_id=r.session_id'+where
   :'SELECT r.session_id,r.record_json,NULL AS epoch,0 AS last_activity_at,NULL AS derived_turn_item_id,0 AS last_sequence FROM agent_session_records r'+where;
  const rows=ids?db.prepare(sql).all(...ids):db.prepare(sql).all();
  const itemStmt=hasChat&&hasItems?db.prepare('SELECT lifecycle_state,payload_json FROM journal_items WHERE session_id=? AND epoch=? AND item_id=?'):null;
  for(const row of rows){
   if(!uuid.test(row.session_id))continue;
   const id=row.session_id.toLowerCase();
   let rec;try{rec=JSON.parse(row.record_json)}catch{continue}
   const name=typeof rec.conversationName==='string'?rec.conversationName.trim():'';
   const chain=Array.isArray(rec.providerHandleChain)?rec.providerHandleChain:[];
   if(!ids&&!name&&!(row.last_sequence>0)&&!chain.length)continue;
   let model=typeof rec.options?.model==='string'?rec.options.model:'';
   const effort=typeof rec.options?.effort==='string'?rec.options.effort:'';
   if(!model&&chain.length){
    try{
     const cursor=chain.at(-1)?.handle?.resumeCursor;
     if(typeof cursor==='string'){
      const parsed=JSON.parse(cursor);
      if(typeof parsed?.model==='string')model=parsed.model
     }
    }catch{}
   }
   let turnState='',startedAt=0,tokens;
   if(itemStmt&&row.derived_turn_item_id&&row.epoch){
    try{
     const ti=itemStmt.get(row.session_id,row.epoch,row.derived_turn_item_id);
     if(ti){
      turnState=typeof ti.lifecycle_state==='string'?ti.lifecycle_state:'';
      try{
       const pl=JSON.parse(ti.payload_json||'{}');
       if(!turnState&&typeof pl?.body?.state==='string')turnState=pl.body.state;
       startedAt=Number(pl?.body?.startedAt||pl?.body?.requestedAt||pl?.observedAt)||0;
       const u=pl?.body?.contextUsage?.used?.usage;
       if(u){
        const total=(Number(u.inputTokens)||0)+(Number(u.outputTokens)||0)+(Number(u.cacheCreationInputTokens)||0);
        if(Number.isFinite(total)&&total>0)tokens=total
       }
      }catch{}
     }
    }catch{}
   }
   map.set(id,{
    id,provider:typeof rec.provider==='string'?rec.provider:'',
    title:name,createdAt:Number(rec.createdAt)||0,updatedAt:Number(rec.updatedAt)||0,
    lastActivityAt:Number(row.last_activity_at)||0,
    workspaceId:typeof rec.location?.workspaceId==='string'?rec.location.workspaceId:'',
    model,effort,turnState,startedAt,tokens
   })
  }
 }catch{}finally{try{db?.close()}catch{}}
 return map
}
function cleanTitle(raw,fallback){
 const t=typeof raw==='string'?raw.replace(/\s+/g,' ').trim().slice(0,160):'';
 return t||fallback
}
function mapOrcaState(raw){
 if(raw==='working'||raw==='running')return 'running';
 if(raw==='waiting'||raw==='blocked')return 'waiting';
 return 'idle'
}
function list(extraDirs=[]){
 const deadline=Date.now()+6500,profiles=discoverProfiles(extraDirs,true,deadline);
 if(!profiles.length)return {items:[],warnings:[]};
 const exe=orcaPath(),byId=new Map(),ambiguous=new Set(),warnings=[];
 for(const p of profiles){
  const dbMap=readDomainDb(p.dir);
  const liveMap=new Map();
  if(exe&&deadline-Date.now()>600){
   const res=runOrca(exe,p.dir,p.isDesktop,['agent','list','--json'],Math.min(2500,deadline-Date.now()));
   for(const a of res?.result?.agents||[]){
    if(uuid.test(a?.orcaSessionId))liveMap.set(a.orcaSessionId.toLowerCase(),a)
   }
  }
  const allIds=new Set([...liveMap.keys(),...dbMap.keys()]);
  for(const id of allIds){
   if(byId.has(id)){ambiguous.add(id);continue}
   const live=liveMap.get(id),db=dbMap.get(id);
   const worktreeId=(typeof live?.worktreeId==='string'?live.worktreeId:'')||db?.workspaceId||'';
   const worktreePath=extractWorktreePath(worktreeId);
   const folder=cleanTitle(live?.workspace||live?.repo||(worktreePath?path.basename(worktreePath):''),'');
   const agent=(typeof live?.agent==='string'?live.agent:'')||db?.provider||'';
   const orcaKind=live?.kind==='terminal'?'terminal':'chat';
   const title=cleanTitle(live?.title||db?.title,[folder,agent].filter(Boolean).join(' · ')||'Orca · '+id.slice(0,8));
   const date=Math.max(Number(live?.updatedAt)||0,db?.lastActivityAt||0,db?.updatedAt||0);
   const mode=p.isDesktop?(orcaKind==='terminal'?'orca-terminal':'orca-chat'):'orca-headless';
   byId.set(id,{
    id,key:'orca:'+id,type:'orca',group:'orca',mode,title,date,folder,
    workspace:cleanTitle(live?.workspace||folder,''),repo:cleanTitle(live?.repo,''),
    agent,orcaKind,worktreeId,worktreePath,paneKey:typeof live?.paneKey==='string'?live.paneKey:'',
    orcaDir:p.dir,orcaDesktop:p.isDesktop
   })
  }
 }
 if(ambiguous.size){
  for(const id of ambiguous){
   const item=byId.get(id);
   if(item){
    item.ambiguous=true;item.mode='orca-headless';
    item.orcaDir='';item.orcaDesktop=false;item.paneKey='';item.worktreeId='';item.worktreePath=''
   }
  }
  warnings.push('部分 Orca 会话在多个配置中重复，已降级为只读引用。')
 }
 return {items:[...byId.values()],warnings}
}
function liveStatus(ids,extraDirs=[]){
 const cleanIds=[...new Set((Array.isArray(ids)?ids:[]).filter(x=>typeof x==='string').map(x=>x.replace(/^orca:/i,'').toLowerCase()).filter(x=>uuid.test(x)))];
 if(!cleanIds.length)return {};
 const deadline=Date.now()+4500,profiles=discoverProfiles(extraDirs,false,deadline),exe=orcaPath();
 const statuses={},ambiguous=new Set();
 for(const p of profiles){
  const dbMap=readDomainDb(p.dir,cleanIds),liveMap=new Map();
  if(exe&&deadline-Date.now()>500){
   const res=runOrca(exe,p.dir,p.isDesktop,['agent','list','--json'],Math.min(2200,deadline-Date.now()));
   for(const a of res?.result?.agents||[]){
    if(uuid.test(a?.orcaSessionId))liveMap.set(a.orcaSessionId.toLowerCase(),a)
   }
  }
  for(const id of cleanIds){
   const live=liveMap.get(id),db=dbMap.get(id);
   if(!live&&!db)continue;
   const key='orca:'+id;
   if(statuses[key]||ambiguous.has(key)){delete statuses[key];ambiguous.add(key);continue}
   const state=live?mapOrcaState(live.state):mapOrcaState(db.turnState);
   const worktreePath=extractWorktreePath((typeof live?.worktreeId==='string'?live.worktreeId:'')||db?.workspaceId||'');
   const folder=cleanTitle(live?.workspace||live?.repo||(worktreePath?path.basename(worktreePath):''),'');
   const agent=(typeof live?.agent==='string'?live.agent:'')||db?.provider||'';
   const orcaKind=live?.kind==='terminal'?'terminal':'chat';
   const startedAt=(state==='running'||state==='waiting')?(db?.startedAt||0):0;
   const updatedAt=Math.max(Number(live?.updatedAt)||0,db?.lastActivityAt||0,db?.updatedAt||0);
   statuses[key]={
    state,startedAt,updatedAt,
    ...(folder?{folder}:{}),...(agent?{agent}:{}),orcaKind,
    ...(db?.model?{model:db.model}:{}),...(db?.effort?{effort:db.effort}:{}),
    ...(db?.tokens!==undefined?{tokens:db.tokens}:{})
   }
  }
 }
 return statuses
}
function bindProfiles(extraDir){
 if(typeof extraDir==='string'&&extraDir.trim()){
  if(!isTrustedLocalDir(extraDir))return [];
  const resolved=path.resolve(extraDir),desk=defaultDir();
  if(!isRegularFile(path.join(resolved,'agent-session-domain.db'))&&!isRegularFile(path.join(resolved,'orca-runtime.json')))return [];
  return [{dir:resolved,isDesktop:resolved.toLowerCase()===desk.toLowerCase()}]
 }
 return discoverProfiles([],false)
}
function detail(id,extraDir=''){
 if(!uuid.test(id))return {dirs:[]};
 const clean=id.toLowerCase(),profiles=bindProfiles(extraDir),exe=orcaPath(),matches=[];
 for(const p of profiles){
  const db=readDomainDb(p.dir,[clean]).get(clean);
  if(db){matches.push(extractWorktreePath(db.workspaceId));continue}
  if(exe){
   const res=runOrca(exe,p.dir,p.isDesktop,['agent','list','--json'],2500);
   const hit=(res?.result?.agents||[]).find(a=>uuid.test(a?.orcaSessionId)&&a.orcaSessionId.toLowerCase()===clean);
   if(hit)matches.push(extractWorktreePath(hit.worktreeId))
  }
 }
 if(matches.length!==1||!matches[0])return {dirs:[]};
 return {dirs:[matches[0]]}
}
function excerpt(id,extraDir=''){
 const fail={reason:'未能读取 Orca 最近答复，请手动摘录'};
 if(!uuid.test(id))return fail;
 const clean=id.toLowerCase(),exe=orcaPath();
 if(!exe)return fail;
 let profiles=bindProfiles(extraDir);
 if(!extraDir&&profiles.length>1){
  profiles=profiles.filter(p=>{
   if(readDomainDb(p.dir,[clean]).has(clean))return true;
   const res=runOrca(exe,p.dir,p.isDesktop,['agent','list','--json'],2000);
   return !!(res?.result?.agents||[]).some(a=>uuid.test(a?.orcaSessionId)&&a.orcaSessionId.toLowerCase()===clean)
  })
 }
 if(profiles.length!==1)return fail;
 const p=profiles[0];
 let text='';
 const read=runOrca(exe,p.dir,p.isDesktop,['agent','read','orca_session_id:'+clean,'--limit','10','--json'],4000);
 const entries=read?.result?.entries;
 if(Array.isArray(entries)){
  for(let i=entries.length-1;i>=0;i--){
   const e=entries[i];
   if(e?.kind==='message'&&e.role==='assistant'&&typeof e.text==='string'&&e.text.trim()){text=e.text.trim();break}
  }
 }
 if(!text){
  const listRes=runOrca(exe,p.dir,p.isDesktop,['agent','list','--json'],2500);
  const hit=(listRes?.result?.agents||[]).find(a=>uuid.test(a?.orcaSessionId)&&a.orcaSessionId.toLowerCase()===clean);
  if(typeof hit?.lastAssistantMessage==='string'&&hit.lastAssistantMessage.trim())text=hit.lastAssistantMessage.trim()
 }
 if(!text)return fail;
 return {excerpt:text.length>3900?text.slice(0,3900)+'…（已截断）':text}
}
function findDesktopOrcaPid(exe){
 const roots=trustedOrcaRoots(exe);
 try{
  const cmd="[Console]::OutputEncoding=[Text.Encoding]::UTF8;Get-Process -Name 'Orca' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path } | ForEach-Object { [string]$_.Id + [char]9 + $_.Path };exit 0";
  const out=execFileSync(runtime.ps,['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:3000,encoding:'utf8'});
  for(const line of out.split(/\r?\n/)){
   const tab=line.indexOf('\t');
   if(tab<=0)continue;
   const pid=Number(line.slice(0,tab).trim()),procExe=line.slice(tab+1).trim();
   if(Number.isInteger(pid)&&pid>0&&isTrustedOrcaExe(procExe,roots))return pid
  }
 }catch{}
 return 0
}
function activateWindow(pid){
 if(!pid)return false;
 try{
  execFileSync(runtime.ps,['-NoProfile','-NonInteractive','-Command',`(New-Object -ComObject WScript.Shell).AppActivate(${pid}) | Out-Null;exit 0`],{windowsHide:true,timeout:2500});
  return true
 }catch{return false}
}
function openSession(id,extraDir='',expectedMeta=null){
 if(!uuid.test(id))return {event:'tip',text:'会话 ID 无效'};
 const clean=id.toLowerCase(),title=cleanTitle(expectedMeta?.title,'');
 const profiles=extraDir?bindProfiles(extraDir):[];
 if(profiles.length!==1||!profiles[0].isDesktop){
  return {event:'find',type:'orca-headless',id:clean,title,focused:false}
 }
 const p=profiles[0],exe=orcaPath(),pid=findDesktopOrcaPid(exe);
 if(!exe||!pid)return {event:'find',type:'orca',id:clean,title,focused:false};
 const show=runOrca(exe,p.dir,true,['agent','show','orca_session_id:'+clean,'--json'],3000);
 const places=Array.isArray(show?.result?.places)?show.result.places:[];
 if(places.length!==1){
  return {event:'find',type:'orca',id:clean,title:cleanTitle(places[0]?.title,title),focused:false}
 }
 const place=places[0];
 if(place.kind==='terminal'&&typeof place.paneKey==='string'&&place.paneKey){
  const terms=runOrca(exe,p.dir,true,['terminal','list','--json'],3000);
  const matches=(terms?.result?.terminals||[]).filter(t=>(t.tabId+':'+t.leafId)===place.paneKey);
  if(matches.length===1&&termHandle.test(matches[0].handle)){
   const sw=runOrca(exe,p.dir,true,['terminal','switch','--terminal',matches[0].handle,'--json'],3000);
   if(sw?.ok){activateWindow(pid);return {event:'tip',text:'已切换到 Orca 终端会话'}}
  }
  return {event:'find',type:'orca',id:clean,title:cleanTitle(place.title,title),focused:false}
 }
 if(place.kind==='chat'){
  if(typeof place.worktreeId==='string'&&place.worktreeId.includes('::')){
   runOrca(exe,p.dir,true,['worktree','activate','--worktree','id:'+place.worktreeId,'--json'],2500)
  }
  const focused=activateWindow(pid);
  return {event:'find',type:'orca',id:clean,title:cleanTitle(place.title,title),focused}
 }
 return {event:'find',type:'orca',id:clean,title:cleanTitle(place.title,title),focused:false}
}

module.exports={list,liveStatus,detail,excerpt,openSession,orcaPath,defaultDir,isTrustedLocalDir};
