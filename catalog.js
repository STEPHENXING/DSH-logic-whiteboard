'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function query(file,sql){
 const {DatabaseSync}=require('node:sqlite');
 const db=new DatabaseSync(file,{readOnly:true});
 try{return db.prepare(sql).all()}finally{db.close()}
}
function sidebar(base){
 let data={},expanded=new Map();
 try{
  const rows=query(path.join(base,'.codex-global-state.sqlite'),
    "SELECT key,value FROM settings WHERE (scope='global' AND key IN ('local-projects','project-order','thread-project-assignments','projectless-thread-ids','sidebar-project-thread-orders')) OR key='flat-project-sidebar-preferences-v1' OR key LIKE 'sidebar-project-expanded-v1-codex:%'");
  for(const row of rows){
   let value;try{value=JSON.parse(row.value)}catch{continue}
   if(row.key.startsWith('sidebar-project-expanded-v1-codex:')){
    const id=row.key.split(':').at(-1);
    if(!expanded.has(id))expanded.set(id,new Set());
    expanded.get(id).add(value)
   }else data[row.key]=value
  }
 }catch{try{data=JSON.parse(fs.readFileSync(path.join(base,'.codex-global-state.json'),'utf8'))}catch{}}
 const byId=data['local-projects']||{},orders=data['sidebar-project-thread-orders']||{};
 const groups=[...new Set([...(data['project-order']||[]),...Object.keys(byId)])].filter(id=>byId[id]).map(id=>{
  const states=expanded.get(id);
  return {id,title:byId[id].name||path.basename(byId[id].rootPaths?.[0]||'')||'未命名项目',open:states?.size===1&&states.has(true)}
 });
 return {groups,assign:data['thread-project-assignments']||{},loose:new Set(data['projectless-thread-ids']||[]),orders,sort:data['flat-project-sidebar-preferences-v1']?.chatSortMode}
}
function catalog(opts={}){
 const home=os.homedir(), base=process.env.CODEX_HOME||path.join(home,'.codex');
 const sessions=new Map(),warnings=[],projects=[];
 function add(type,id,title,date,mode,folder=''){
  if(!uuid.test(id))return;
  const key=type+':'+id;
  sessions.set(key,{key,type,id,title:String(title||'未命名会话').replace(/\s+/g,' ').trim().slice(0,160),date:date||0,mode,folder});
 }
 try{
  const name=fs.readdirSync(base).filter(n=>/^state_\d+\.sqlite$/.test(n)).sort((a,b)=>parseInt(b.slice(6))-parseInt(a.slice(6)))[0];
  const file=path.join(base,name),meta=sidebar(base);
  projects.push(...meta.groups);
  const byId=new Map(projects.map(g=>[g.id,g]));
  const cols=new Set(query(file,'PRAGMA table_info(threads)').map(c=>c.name));
  const fields=['id','name','updated_at','updated_at_ms','created_at','recency_at','recency_at_ms','cwd','thread_source','project_id','attached_thread_parent_id'].filter(c=>cols.has(c));
  fields.push("substr(title,1,160) title");
  if(cols.has('source'))fields.push("substr(source,1,13) origin");
  for(const row of query(file,'SELECT '+fields.join(',')+' FROM threads WHERE archived=0')){
   const assigned=meta.assign[row.id]?.projectId||row.project_id;
   const project=byId.get(assigned),dir=row.cwd||'';
   const date=meta.sort==='created_at'?row.created_at*1000:row.recency_at_ms||(row.recency_at||row.updated_at)*1000;
   add('codex',row.id,row.name||row.title,date,'codex',project?.title||path.basename(dir));
   const i=sessions.get('codex:'+row.id);if(!i)continue;
   i.changed=row.updated_at_ms||row.updated_at*1000;i.aux=!!row.attached_thread_parent_id||row.thread_source==='subagent'||row.origin?.startsWith('{"subagent"');
   if(project){
    i.group=project.id;
    const order=meta.orders[project.id];
    if(meta.sort==='manual'&&Array.isArray(order)&&order.includes(i.id))i.rank=order.indexOf(i.id)
   }else if(meta.loose.has(row.id))i.group='recent';
   else if(!meta.groups.length&&dir){
    i.group='dir:'+dir.toLowerCase();
    if(!byId.has(i.group)){const g={id:i.group,title:i.folder||dir,open:false};projects.push(g);byId.set(g.id,g)}
   }else i.group='other';
  }
 }catch{
  try{
   for(const line of fs.readFileSync(path.join(base,'session_index.jsonl'),'utf8').split('\n')){
    try{const r=JSON.parse(line);add('codex',r.id,r.thread_name,Date.parse(r.updated_at),'codex')}catch{}
   }
   warnings.push('Codex 使用备用索引，可能包含旧记录。')
  }catch{warnings.push('未能读取 Codex 会话索引。')}
 }
 try{
  const f=path.join(home,'.gemini','antigravity','conversation_summaries.db');
  for(const r of query(f,'SELECT conversation_id id, title, last_modified_time t FROM conversation_summaries')){
   add('agy',r.id,r.title,Date.parse(r.t),'desktop');

  }
 }catch{warnings.push('未能读取 Antigravity 索引。')}
 try{
  const desktop=require('./claude.cjs').desktop();
  for(const i of desktop.items)sessions.set(i.key,i);
  if(desktop.incomplete)warnings.push('部分 Claude Desktop 会话元数据有误。')
 }catch{warnings.push('未能读取 Claude Desktop 索引。')}
 if(!opts.skipOrca){
  try{
   const orca=require('./orca.cjs').list();
   for(const i of orca.items)if(!sessions.has(i.key))sessions.set(i.key,i);
   if(orca.warnings?.length)warnings.push(...orca.warnings)
  }catch{warnings.push('未能读取 Orca 索引。')}
 }
 return {items:[...sessions.values()].sort((a,b)=>b.date-a.date),warnings,projects}
}
if(require.main===module)process.stdout.write(JSON.stringify(catalog()));
module.exports={catalog};


