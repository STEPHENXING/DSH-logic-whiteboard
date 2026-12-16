'use strict';
// Desktop's local_ session id is stable even when the embedded CLI changes id.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function local(s){return typeof s==='string'&&s.startsWith('local_')&&uuid.test(s.slice(6))?s.slice(6).toLowerCase():null}
function entries(dir){
 try{
  const stat=fs.lstatSync(dir);
  if(stat.isDirectory()&&!stat.isSymbolicLink())return fs.readdirSync(dir,{withFileTypes:true})
 }catch{}
 return []
}
function dirs(dir){return entries(dir).filter(e=>e.isDirectory()&&!e.isSymbolicLink()).map(e=>path.join(dir,e.name))}
function desktop(roots=[process.env.LOCALAPPDATA,process.env.APPDATA,path.join(os.homedir(),'AppData/Local'),path.join(os.homedir(),'AppData/Roaming')]){
 const records=new Map(),ambiguous=new Set(),byCli=new Map();
 let incomplete=false;
 const unique=new Map();
 for(const root of roots.filter(Boolean)){
  const resolved=path.resolve(root);
  unique.set(process.platform==='win32'?resolved.toLowerCase():resolved,resolved)
 }
 for(const base of unique.values()){
  for(const app of ['Claude-3p','Claude','Claude Nest-3p']){
   const dir=path.join(base,app);
   if(!fs.lstatSync(dir,{throwIfNoEntry:false})?.isDirectory())continue;
   for(const kind of ['claude-code-sessions','local-agent-mode-sessions']){
    for(const scope of dirs(path.join(dir,kind)).flatMap(dirs)){
     for(const f of entries(scope)){
      if(!f.isFile()||!f.name.endsWith('.json'))continue;
      const id=local(f.name.slice(0,-5));
      if(!id)continue;
      try{
       const file=path.join(scope,f.name),st=fs.lstatSync(file);
       if(!st.isFile()||st.size>4*1024*1024){incomplete=true;continue}
       const o=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
       if(local(o.sessionId)!==id||o.isArchived||o.archived)continue;
       if(records.has(id)){ambiguous.add(id);continue}
       const parent=o.lineageDetached?null:local(o.forkedFromSessionId);
       const cwd=typeof o.cwd==='string'?o.cwd:'';
       const item={id,key:'claude:'+id,type:'claude',group:'claude',mode:'desktop',
        title:typeof o.title==='string'&&o.title.trim()?o.title.replace(/\s+/g,' ').trim().slice(0,160):'Claude Desktop · '+id.slice(0,8),
        date:Number(o.lastActivityAt)||st.mtimeMs,folder:path.basename(cwd)};
       records.set(id,{scope,parent,item,cwd});
       if(uuid.test(o.cliSessionId)){
        const cli=o.cliSessionId.toLowerCase();
        byCli.set(cli,byCli.has(cli)?null:id)
       }
      }catch{incomplete=true}
     }
    }
   }
  }
 }
 for(const id of ambiguous)records.delete(id);
 for(const [id,r] of records){
  if(!r.parent||records.get(r.parent)?.scope!==r.scope)continue;
  const seen=new Set([id]);let p=r.parent;
  while(p&&records.get(p)?.scope===r.scope&&!seen.has(p)){seen.add(p);p=records.get(p).parent}
  if(p&&seen.has(p)){incomplete=true;continue}
  r.item.parentId=r.parent
 }
 const items=[...records.values()].map(r=>r.item);
 function relatives(id){
  const wanted=new Set([id]),links=[];
  for(const i of items)if(i.parentId&&(i.parentId===id||i.id===id)){
   links.push({parent:'claude:'+i.parentId,child:i.key,kind:'fork'});
   wanted.add(i.id);wanted.add(i.parentId)
  }
  return {links,items:items.filter(i=>wanted.has(i.id)),incomplete,ambiguous:ambiguous.size}
 }
 return {items,relatives,incomplete,hasCli:id=>byCli.has(id.toLowerCase()),lookupCli:id=>records.get(byCli.get(id.toLowerCase()))?.item.id,detail:id=>({dirs:records.get(id)?.cwd?[records.get(id).cwd]:[]})}
}
module.exports={desktop};
