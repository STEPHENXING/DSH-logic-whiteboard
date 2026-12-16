'use strict';
// Worker-only. desktop-last-route-v1 is a restoration hint, never proof of focus.
const {DatabaseSync}=require('node:sqlite'),path=require('node:path');
function read(file,fn){
 const db=new DatabaseSync(file,{readOnly:true});
 try{db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000;');return fn(db)}
 finally{db.close()}
}
const routeSQL="SELECT a.value owner,b.value page FROM settings a JOIN settings b "+
 "ON b.scope='electron-owner-atoms:'||json_extract(a.value,'$') AND b.key='desktop-last-route-v1' "+
 "WHERE a.scope='global' AND a.key='electron-renderer-content-owner' LIMIT 2";
const clean=t=>String(t||'').normalize('NFC').replace(/\s+/gu,' ').trim();
function candidate(home,file){
 try{
  const records=read(path.join(home,'.codex-global-state.sqlite'),db=>db.prepare(routeSQL).all());
  if(records.length!==1)return {error:'route'};
  const owner=JSON.parse(records[0].owner),page=JSON.parse(records[0].page);
  if(typeof owner!=='string'||!/^[0-9a-f]{64}$/.test(owner))return {error:'route'};
  const route=typeof page==='string'?page:page&&Object.keys(page).every(k=>k==='route'||k==='row')&&page.route;
  if(typeof route!=='string'||!/^\/local\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(route))return {error:'route'};
  const id=route.slice(7);
  const all=read(file,db=>db.prepare("SELECT id,substr(coalesce(nullif(name,''),title),1,161) label,"+
   "updated_at_ms,attached_thread_parent_id,thread_source,substr(source,1,13) origin FROM threads WHERE archived=0").all());
  const rows=all.filter(r=>!r.attached_thread_parent_id&&r.thread_source!=='subagent'&&!r.origin?.startsWith('{"subagent"'));
  const hit=rows.find(r=>r.id===id);
  if(!hit)return {error:'route'};
  const title=clean(hit.label);
  if(!title||title==='未命名会话'||hit.label.length>160||/(…|\.{3})$/.test(title)||
    rows.some(r=>r!==hit&&(clean(r.label)===title||r.label?.length>160&&clean(r.label).startsWith(title))))
   return {error:'duplicate'};
  return {owner,route,item:{type:'codex',key:'codex:'+id,id,title,mode:'codex',group:'recent',date:hit.updated_at_ms||0,changed:hit.updated_at_ms||0}}
 }catch{return {error:'unavailable'}}
}
module.exports={candidate};
