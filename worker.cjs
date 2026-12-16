const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fileURLToPath}=require('node:url');
const {DatabaseSync}=require('node:sqlite');
const home=process.env.CODEX_HOME||path.join(os.homedir(),'.codex');
const isId=x=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);

function readRow(file,table,idField,id,fields){
 const db=new DatabaseSync(file,{readOnly:true});
 try{
  const cols=db.prepare('pragma table_info('+table+')').all().map(c=>c.name);
  const select=fields.filter(f=>cols.includes(f));
  if(!select.length)return;
  return db.prepare('select '+select.join(',')+' from '+table+' where '+idField+'=?'+(table==='threads'?' and archived=0':'')).get(id);
 }finally{db.close()}
}
function stateFile(){
 const state=fs.readdirSync(home).filter(n=>/^state_\d+\.sqlite$/.test(n)).sort((a,b)=>parseInt(b.slice(6))-parseInt(a.slice(6)))[0];
 return path.join(home,state)
}
function codex(id){
 return readRow(stateFile(),'threads','id',id,['cwd','git_branch','git_sha','rollout_path'])
}
function isRolloutName(base,id){
 if(!base.endsWith('.jsonl'))return false;
 const stem=base.slice(0,-6),sep='-'+id;
 if(stem.endsWith(sep))return true;
 const idx=stem.lastIndexOf(sep+'_');
 return idx>=0&&isId(stem.slice(idx+sep.length+1))
}
function inspectLog(row,id,includeAnswer){
 const fail={reason:'未能验证会话日志，请手动摘录'};
 if(!row?.rollout_path)return fail;
 const root=fs.realpathSync.native(path.join(home,'sessions')),file=fs.realpathSync.native(row.rollout_path);
 const rel=path.relative(root,file);
 if(rel.startsWith('..')||path.isAbsolute(rel)||!isRolloutName(path.basename(file),id))return fail;
 const fd=fs.openSync(file,'r');
 try{
  const size=fs.fstatSync(fd).size;
  function read(offset,n){
   const buf=Buffer.alloc(Math.min(n,size-offset));
   return buf.toString('utf8',0,fs.readSync(fd,buf,0,buf.length,offset))
  }
  const head=JSON.parse(read(0,65536).split('\n')[0]);
  const m=head.payload;
  if(head.type!=='session_meta'||(m.id||m.session_id)!==id)return fail;
  const fork=m.forked_from_id;
  if(fork&&!isId(fork))return fail;
  const info={parent:fork||'',ordinal:m.forked_from_ordinal_exclusive};
  if(includeAnswer==='git'){
   // Read the bounded tail on explicit request only. Return no transcript or shell output.
   const offset=Math.max(0,size-16*1024*1024),created=Date.parse(m.timestamp||head.timestamp);
   const hints=new Set(),calls=new Set();
   let eligible=!fork;
   for(const line of read(offset,size-offset).split('\n').slice(offset?1:0)){
    if(!/exec_command_end|function_call|custom_tool_call|user_message/.test(line))continue;
    let e;try{e=JSON.parse(line)}catch{continue}
    const p=e?.payload;if(!p||fork&&!(Date.parse(e.timestamp)>created))continue;
    if(e.type==='event_msg'&&p.type==='user_message')eligible=true;
    if(!eligible)continue;
    let text;
    if(e.type==='event_msg'&&p.type==='exec_command_end'&&p.exit_code===0)text=p.stdout||p.aggregated_output;
    if(e.type==='response_item'&&p.call_id){
     if(['function_call','custom_tool_call'].includes(p.type)&&['exec_command','exec','functions.exec','shell_command'].includes(p.name))calls.add(p.call_id);
     if(['function_call_output','custom_tool_call_output'].includes(p.type)&&calls.delete(p.call_id))text=p.output;
    }
    if(typeof text!=='string')continue;
    for(const match of text.matchAll(/(?:^|\n)\[[^\]\r\n]{1,200} ([a-f0-9]{7,64})\] [^\r\n]+/g))hints.add(match[1]);
   }
   return {hints:[...hints].slice(-100),partial:!!offset||hints.size>100}
  }
  if(!includeAnswer)return {...info,spawnedBy:m.source?.subagent?.thread_spawn?.parent_thread_id};
  const offset=Math.max(0,size-2*1024*1024),created=Date.parse(m.timestamp||head.timestamp);
  let eligible=!fork,answer='';
  for(const line of read(offset,size-offset).split('\n').slice(offset?1:0)){
   let e;try{e=JSON.parse(line)}catch{continue}
   const p=e?.payload;if(!p)continue;
   if(fork&&!(Date.parse(e.timestamp)>created))continue;
   const msg=e.type==='event_msg',response=e.type==='response_item'&&p.type==='message';
   if((msg&&p.type==='user_message')||(response&&p.role==='user'))eligible=true;
   if(!eligible)continue;
   let text;
   if(msg&&p.type==='task_complete')text=p.last_agent_message;
   if(msg&&p.type==='agent_message'&&p.phase==='final_answer')text=p.message;
   if(response&&p.role==='assistant'&&p.phase==='final_answer'&&Array.isArray(p.content))
    text=p.content.filter(c=>c.type==='output_text'&&typeof c.text==='string').map(c=>c.text).join('\n');
   if(typeof text==='string'&&text.trim())answer=text.trim()
  }
  return answer?{...info,excerpt:answer.length>3900?answer.slice(0,3900)+'…（已截断）':answer}:
   {...info,reason:fork?'未找到可验证的分支独立答复，请手动摘录':'日志尾部没有最终答复，请手动摘录'}
 }finally{fs.closeSync(fd)}
}
function details(type,id,extra){
 if(!isId(id))return {};
 if(type==='orca')return require('./orca.cjs').detail(id,extra);
 if(type==='agy'){
  const row=readRow(path.join(os.homedir(),'.gemini','antigravity','conversation_summaries.db'),'conversation_summaries','conversation_id',id,['workspace_uris']);
  const dirs=[];
  let paths;try{paths=JSON.parse(row?.workspace_uris||'[]')}catch{}
  if(!Array.isArray(paths)||!paths.every(x=>typeof x==='string'))return {dirs};
  for(const raw of paths){
   try{
    const u=new URL(raw);
    if(/^file:\/\/\//i.test(raw)&&u.protocol==='file:'&&!u.host)dirs.push(fileURLToPath(u))
   }catch{}
  }
  return {dirs:[...new Set(dirs)]}
 }
 if(type!=='codex')return {};
 const row=codex(id);
 let info;try{info=inspectLog(row,id,false)}catch{}
 return {dirs:row?.cwd?[row.cwd]:[],historic:row?.git_branch,commit:row?.git_sha,parent:info?.parent,ordinal:info?.ordinal}
}
// Only inspect explicit parent identifiers. Never infer family from titles or common projects.
function relatives(type,id){
 if(type==='claude'&&isId(id))return require('./claude.cjs').desktop().relatives(id);
 if(type==='orca'&&isId(id))return {links:[],items:[]};
 if(!['codex','agy'].includes(type)||!isId(id))throw Error('Invalid session');
 const pairs=new Map();
 function add(p,c,kind){
  if((p!==id&&c!==id)||p===c||!isId(p)||!isId(c))return;
  const parent=type+':'+p,child=type+':'+c,key=parent+'/'+child;
  if(!pairs.has(key))pairs.set(key,{parent,child,kind})
 }
 let missingHead=false;
 if(type==='codex'){
  const db=new DatabaseSync(stateFile(),{readOnly:true});
  try{
   const cols=new Set(db.prepare('PRAGMA table_info(threads)').all().map(c=>c.name));
   const fields=['id','rollout_path','forked_from_id','attached_thread_parent_id'].filter(k=>cols.has(k));
   for(const row of db.prepare('SELECT '+fields.join(',')+' FROM threads WHERE archived=0').iterate()){
    if(!isId(row.id))continue;
    let info;
    try{info=inspectLog(row,row.id,false)}catch{}
    if(row.id===id&&info?.parent===undefined)missingHead=true;
    add(info?.parent||row.forked_from_id,row.id,'fork');
    add(info?.spawnedBy,row.id,'spawn');
    add(row.attached_thread_parent_id,row.id,'attached')
   }
   if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='thread_spawn_edges'").get()){
    for(const r of db.prepare('SELECT parent_thread_id,child_thread_id FROM thread_spawn_edges WHERE parent_thread_id=? OR child_thread_id=?').all(id,id))
     add(r.parent_thread_id,r.child_thread_id,'spawn')
   }
  }finally{db.close()}
 }else{
  for(const x of agGraph(id).links)add(x.parent,x.child,x.fork?'fork':'native')
 }
 const links=[...pairs.values()],wanted=new Set(links.flatMap(r=>[r.child,r.parent]));
 wanted.add(type+':'+id);
 const items=require('./catalog').catalog({skipOrca:true}).items.filter(i=>wanted.has(i.key));
 return {links,items,missingHead}
}
function agGraph(id){
 const db=new DatabaseSync(path.join(os.homedir(),'.gemini','antigravity','conversation_summaries.db'),{readOnly:true});
 try{db.exec('BEGIN');return require('./ag-native.cjs').graph(db,id)}
 finally{db.close()}
}
function codexTurnState(row,id){
 if(!row?.rollout_path)return {active:false,startedAt:0,mtimeMs:0};
 const root=fs.realpathSync.native(path.join(home,'sessions')),file=fs.realpathSync.native(row.rollout_path);
 const rel=path.relative(root,file);
 if(rel.startsWith('..')||path.isAbsolute(rel)||!isRolloutName(path.basename(file),id))return {active:false,startedAt:0,mtimeMs:0};
 const st=fs.statSync(file);
 if(Date.now()-st.mtimeMs>2*3600*1000)return {active:false,startedAt:0,mtimeMs:st.mtimeMs};
 const fd=fs.openSync(file,'r');
 try{
  const chunk=512*1024,limit=32*1024*1024;
  let pos=st.size,scanned=0,tail=Buffer.alloc(0),active=false,startedAt=0,sawWork=false;
  while(pos>0&&scanned<limit){
   const len=Math.min(pos,chunk,limit-scanned);
   pos-=len;scanned+=len;
   const buf=Buffer.alloc(len);
   fs.readSync(fd,buf,0,len,pos);
   const combined=tail.length?Buffer.concat([buf,tail]):buf;
   let start=0;
   if(pos>0){
    const nl=combined.indexOf(10);
    if(nl<0){tail=combined.length>4*1024*1024?Buffer.alloc(0):combined;continue}
    tail=combined.subarray(0,nl);
    start=nl+1
   }else tail=Buffer.alloc(0);
   const lines=combined.subarray(start).toString('utf8').split('\n');
   for(let i=lines.length-1;i>=0;i--){
    const line=lines[i];
    if(!line)continue;
    if(!sawWork&&/"(?:reasoning|custom_tool_call|function_call|item_completed|token_count|agent_message)"/.test(line))sawWork=true;
    if(!/"(?:task_complete|turn_aborted|task_started|user_message)"/.test(line))continue;
    let e;try{e=JSON.parse(line)}catch{continue}
    if(e?.type!=='event_msg'||!e.payload)continue;
    const pt=e.payload.type;
    if(pt==='task_complete'||pt==='turn_aborted'){
     return active?{active:true,startedAt,mtimeMs:st.mtimeMs}:{active:false,startedAt:0,mtimeMs:st.mtimeMs}
    }
    if(pt==='task_started'){
     return {active:true,startedAt:Date.parse(e.timestamp)||startedAt,mtimeMs:st.mtimeMs}
    }
    if(pt==='user_message'){
     active=true;startedAt=Date.parse(e.timestamp)||startedAt
    }
   }
  }
  if(active)return {active:true,startedAt,mtimeMs:st.mtimeMs};
  if(pos>0&&sawWork)return {active:true,startedAt:0,mtimeMs:st.mtimeMs};
  return {active:false,startedAt:0,mtimeMs:st.mtimeMs}
 }finally{fs.closeSync(fd)}
}
function liveStatus(raw,extraRaw){
 const statuses={};
 let list;try{list=JSON.parse(raw)}catch{return {statuses}}
 if(!Array.isArray(list))return {statuses};
 const agyIds=[],codexIds=[],orcaIds=[];
 const seen=new Set();
 for(const k of list){
  if(typeof k!=='string'||seen.has(k)||!/^(agy|codex|orca):[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(k))continue;
  seen.add(k);
  if(seen.size>200)break;
  const [type,id]=k.split(':');
  if(type==='agy')agyIds.push(id);
  else if(type==='codex')codexIds.push(id);
  else if(type==='orca')orcaIds.push(id)
 }
 if(agyIds.length){
  try{
   const db=new DatabaseSync(path.join(os.homedir(),'.gemini','antigravity','conversation_summaries.db'),{readOnly:true});
   try{
    const cols=new Set(db.prepare('pragma table_info(conversation_summaries)').all().map(c=>c.name));
    const wanted=['conversation_id','status','not_fully_idle','killed','last_user_input_time','last_modified_time','step_count','last_user_input_step_index','workspace_uris'].filter(c=>cols.has(c));
    if(wanted.includes('conversation_id')){
     const sql='select '+wanted.join(',')+' from conversation_summaries where conversation_id in ('+agyIds.map(()=>'?').join(',')+')';
     for(const r of db.prepare(sql).all(...agyIds)){
      let folder='';
      try{
       const uris=JSON.parse(r.workspace_uris||'[]');
       if(Array.isArray(uris))for(const u of uris){
        if(typeof u==='string'&&/^file:\/\/\//i.test(u)){
         const parsed=new URL(u);
         if(parsed.protocol==='file:'&&!parsed.host){folder=path.basename(fileURLToPath(parsed));break}
        }
       }
      }catch{}
      const state=r.status==='CASCADE_RUN_STATUS_RUNNING'?'running':r.not_fully_idle?'busy':r.killed?'killed':'idle';
      const steps=Number.isFinite(r.step_count)?r.step_count:undefined;
      const turnSteps=steps!==undefined&&Number.isFinite(r.last_user_input_step_index)&&steps>=r.last_user_input_step_index?steps-r.last_user_input_step_index:undefined;
      statuses['agy:'+r.conversation_id]={
       state,startedAt:Date.parse(r.last_user_input_time)||0,updatedAt:Date.parse(r.last_modified_time)||0,
       ...(steps!==undefined?{steps}:{}),...(turnSteps!==undefined?{turnSteps}:{}),...(folder?{folder}:{})
      }
     }
    }
   }finally{db.close()}
  }catch{}
 }
 if(codexIds.length){
  try{
   const db=new DatabaseSync(stateFile(),{readOnly:true});
   try{
    const cols=new Set(db.prepare('pragma table_info(threads)').all().map(c=>c.name));
    const wanted=['id','model','reasoning_effort','tokens_used','git_branch','cwd','created_at','updated_at','updated_at_ms','rollout_path'].filter(c=>cols.has(c));
    if(wanted.includes('id')){
     const sql='select '+wanted.join(',')+' from threads where archived=0 and id in ('+codexIds.map(()=>'?').join(',')+')';
     for(const r of db.prepare(sql).all(...codexIds)){
      let turn={active:false,startedAt:0,mtimeMs:0};
      try{turn=codexTurnState(r,r.id)}catch{}
      const updated=Math.max(r.updated_at_ms||(r.updated_at?r.updated_at*1000:0),turn.mtimeMs||0);
      const folder=r.cwd?path.basename(r.cwd):'';
      statuses['codex:'+r.id]={
       state:turn.active?'running':'idle',startedAt:turn.active?turn.startedAt:0,updatedAt:updated,
       ...(folder?{folder}:{}),...(r.model?{model:r.model}:{}),...(r.reasoning_effort?{effort:r.reasoning_effort}:{}),
       ...(Number.isFinite(r.tokens_used)?{tokens:r.tokens_used}:{}),...(r.git_branch?{branch:r.git_branch}:{}),
       ...(r.created_at?{createdAt:r.created_at*1000}:{})
      }
     }
    }
   }finally{db.close()}
  }catch{}
 }
 if(orcaIds.length){
  try{
   let extraDirs=[];
   try{
    const parsed=extraRaw?JSON.parse(extraRaw):[];
    if(Array.isArray(parsed))extraDirs=parsed.filter(d=>typeof d==='string').slice(0,8)
   }catch{}
   Object.assign(statuses,require('./orca.cjs').liveStatus(orcaIds,extraDirs))
  }catch{}
 }
 return {statuses}
}
const [action,key,id,extra]=process.argv.slice(2);
let result={};
if(action==='codexRoute'){
 try{result=require('./codex-route.cjs').candidate(home,stateFile())}
 catch{result={error:'unavailable'}}
}
if(action==='agGraph')result=agGraph(key);
if(action==='relatives')result=relatives(key,id);
if(action==='list')result=require('./catalog').catalog({skipOrca:key==='noorca'});
if(action==='liveStatus')result=liveStatus(key,id);
if(action==='detail'){try{result=details(key,id,extra)}catch{result={dirs:[]}}}
if(action==='orcaExcerpt'&&isId(key))result=require('./orca.cjs').excerpt(key,id);
if(action==='orcaOpen'&&isId(key)){let meta=null;try{meta=extra?JSON.parse(extra):null}catch{}result=require('./orca.cjs').openSession(key,id,meta)}
if(action==='gitHints'&&isId(key)){
 try{result=inspectLog(codex(key),key,'git')}catch{result={}}
}
if(action==='excerpt'&&isId(key)){
 try{result=inspectLog(codex(key),key,true)}catch{result={reason:'日志不可读或头部不完整，请手动摘录'}}
}
process.stdout.write(JSON.stringify(result));
