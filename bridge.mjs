import {setTimeout as delay} from 'node:timers/promises';
import runtime from './runtime.cjs';
import {localPath} from './git.mjs';
import {askCodex} from './codex.mjs';
import shared from './shared.cjs';
import {generate} from './synthesis.mjs';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
export const safeId=s=>typeof s==='string'&&/^[\w.:-]{1,180}$/.test(s);
const channelNames={codex:'Codex',dsh:'DSH',ag:'Antigravity',claude:'Claude Desktop'};
export function dshText(records,after,requestId){
 const events=records.map(r=>r.event).filter(e=>e?.seq>after).sort((a,b)=>a.seq-b.seq);
 const users=events.filter(e=>e.type==='user/message'&&
  !(!e.data?.source?.rpcId&&['runtime-context','time-context','skill-catalog'].includes(e.data?.source?.kind)));
 const end=events.filter(e=>e.type==='turn/end');
 const last=events.filter(e=>e.type==='assistant/message').at(-1);
 if(users.length!==1||users[0].data.source?.rpcId!==requestId||end.length!==1||
    end[0].data.reason?.kind!=='completed'||!last||last.seq<=users[0].seq||last.seq>=end[0].seq)throw Error('无法唯一确认本轮 DSH 答复，请打开会话核对');
 const text=last.data.message.content.filter(x=>x.type==='text').map(x=>x.text).join('\n').trim();
 if(!text)throw Error('本轮没有可用的 DSH 文本');
 return text
}
export async function askDsh({api,workspace,id,mode,cwd,text,signal,onCreated}){
 let sessionId=id;
 const read=()=>api.state({sessionId},signal);
 function idle(state){if(state.running||state.pendingInput?.length||state.queue?.length)throw Error('DSH 会话正在处理其他任务')}
 try{
  signal.throwIfAborted();
  if(id)idle(await read());
  if(!id){
   const ws=workspace?.list().find(w=>localPath(w.path).toLowerCase()===cwd.toLowerCase());
   const fresh=randomUUID();
   sessionId=(await api.create({sessionId:fresh,...(ws?{workspaceId:ws.id}:{cwd})})).sessionId;
   if(sessionId!==fresh)throw Error('DSH 没有创建独立会话')
  }else if(mode==='fork'){
   sessionId=(await api.fork({sessionId,allowMigration:false})).sessionId;
   if(sessionId===id)throw Error('DSH 没有分支')
  }
  if(!safeId(sessionId))throw Error('无效的 DSH 会话');
  if(!id||mode==='fork')onCreated?.(sessionId);
  const before=await read();idle(before);
  const requestId=randomUUID();signal.throwIfAborted();
  const result=await api.prompt({sessionId,requestId,mode:'queue',content:[{type:'text',text}]},signal);
  if(!result.accepted)throw Error('DSH 未接收请求');
  for(;;){
   signal.throwIfAborted();
   const r=await api.wait({sessionId,timeoutMs:10000,afterSeq:before.cursor},signal);
   if(r.reason==='timeout')continue;
   if(r.reason!=='idle')throw Error('请前往 DSH 处理待确认事项');
   const page=await api.events({address:{kind:'session',sessionId},throughSeq:r.state.cursor,maxMessages:64},signal);
   return {type:'dsh',id:sessionId,text:dshText(page.records,before.cursor,requestId)}
  }
 }catch(e){throw Error((/^DSH|^请前往|^无法唯一|^分支已创建|^未能确认/.test(e.message)?e.message:'DSH 请求未完成，请检查模型或接口')+(sessionId?' · 核对 '+sessionId:''))}
}
export function bridge(options,query,items){
 const controller=()=>options.controller?.();
 const supports=()=>['create','fork','state','prompt','events','wait'].every(k=>typeof controller()?.[k]==='function');
 async function dirs(key){
  const i=items.get(key);
  let raw=[];
  if(i)raw=(await query('detail',i.type,i.id)).dirs||[];
  else if(key.startsWith('dsh:')&&safeId(key.slice(4))){
   const s=(await options.sessions?.())?.find(s=>s.header?.id===key.slice(4));
   if(s)raw=[s.header.cwd]
  }
  return raw.map(localPath).filter(x=>{try{return x&&fs.statSync(x).isDirectory()&&localPath(fs.realpathSync(x))}catch{return false}})
 }
 const detect=options.detect||runtime.apps;
 async function destinations(keys){
  const apps=await detect(),projects=new Set();
  for(const key of keys.slice(0,12))for(const dir of await dirs(key))projects.add(dir);
  return {projects:[...projects],terminal:!!runtime.agyPath(),clients:Object.entries(channelNames).filter(([k])=>apps[k]).map(([key,label])=>({
   key,label,auto:key==='dsh'?supports():key==='codex'?!!runtime.codexPath(apps.codex):false
  }))}
 }
 async function currentForks(key){
  if(!/^agy:[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(key))throw Error('请选择 Antigravity 桌面会话');
  const id=key.slice(4);
  const graph=await query('agGraph',id);
  if(!graph?.supported||!graph.exists||!Array.isArray(graph.links))throw Error('无法核对 Antigravity 原会话，请刷新索引。');
  return graph.links.filter(x=>x.parent===id&&x.fork)
 }
 async function baseline(key){
  const rows=await currentForks(key);
  return {baseline:rows.map(x=>x.child),expiresAt:Date.now()+120000}
 }
 async function observeFork(data,signal,onCreated){
  const r=data.route,key=data.sources[0]?.key;
  if(r.mode!=='observe'||data.sources.length!==1||!Array.isArray(r.baseline)||!Number.isSafeInteger(r.expiresAt)||r.expiresAt>Date.now()+120000)throw Error('跟踪参数无效');
  const old=new Set(r.baseline);
  while(Date.now()<r.expiresAt){
   signal.throwIfAborted();
   const fresh=(await currentForks(key)).filter(x=>!old.has(x.child));
   signal.throwIfAborted();
   if(fresh.length>1)return {stopped:'检测到多个分支，请右键来源卡导入父子关系。'};
   if(fresh.length){
    const {child:id,title}=fresh[0];
    if(!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)||key==='agy:'+id)throw Error('分支标识不匹配');
    const session={key:'agy:'+id,id,type:'agy',mode:'desktop',title:title||'Antigravity 分支',date:Date.now()};
    items.set(session.key,session);
    onCreated(session);
    return {session,verify:'请到 Antigravity 发送或核对首轮答复。'}
   }
   await delay(1000,undefined,{signal})
  }
  return {stopped:'跟踪已到期，可右键导入已创建的分支。'}
 }
 async function execute(data,abort,onCreated){
  const r=data.route,branch=r.kind==='branch',extract=r.kind==='extract',source=data.sources[branch?0:r.index];
  if(branch&&r.target==='agy')return observeFork(data,abort,onCreated);
  if(branch&&!['codex','dsh'].includes(r.target))throw Error('分支客户端不可用');
  const type=extract?source.key.split(':')[0]:r.target;
  const signal=AbortSignal.any([abort,AbortSignal.timeout(310000)]);
  if(type==='agy'&&!extract)return (options.generate||generate)(data,signal);
  if(!['codex','dsh'].includes(type))throw Error('该客户端请手动传递');
  const fork=branch&&source.key.startsWith(type+':');
  const id=extract||fork?source.key.slice(type.length+1):undefined;
  const apps=await detect();
  if(!apps[type])throw Error('请先打开 '+channelNames[type]+' 桌面版');
  let cwd=r.cwd;
  if(extract)[cwd]=await dirs(source.key);
  else{
   let found=false;
   for(const s of data.sources)if((await dirs(s.key)).includes(cwd)){found=true;break}
   if(!found)throw Error('目标项目已变化，请重新选择')
  }
  if(!cwd||!localPath(cwd))throw Error('无法核实会话项目，请手动传递');
  if(type==='dsh'&&(!r.consent||!supports()))throw Error('未授权 DSH 或缺少会话接口');
  const text=branch?data.question:extract?r.ask:shared.researchPrompt(data);
  signal.throwIfAborted();
  const known=branch?new Set(items.keys()):null;
  if(branch&&type==='dsh')for(const s of await options.sessions?.()||[])if(s.header?.id)known.add('dsh:'+s.header.id);
  let created;
  function publish(newId){
   const key=type+':'+newId;
   if(!safeId(newId)||newId===id||known.has(key)||(created&&created.key!==key)||
      (type==='codex'&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(newId)))
    throw Error('未能确认独立分支，请检查目标客户端。');
   if(created)return;
   created={id:newId,key,type,mode:type,title:data.question.slice(0,160),folder:cwd,date:Date.now(),group:type==='dsh'?'dsh':'other'};
   if(type==='codex')items.set(key,created);
   onCreated?.(created)
  }
  const args={cwd,id,mode:fork?'fork':r.mode,text,signal,onCreated:branch?publish:undefined};
  const reply=await (options.dispatch?options.dispatch({...args,type}):type==='codex'?
   askCodex({...args,exe:runtime.codexPath(apps.codex)}):askDsh({...args,api:controller(),workspace:options.workspace?.()}));
  if(branch&&reply.type===type)publish(reply.id);
  if(!safeId(reply.id)||type!==reply.type||!reply.text?.trim()||(!branch&&reply.text.length>(extract?16000:32000)))
   throw Error('答复为空、过长或会话未确认，请查看目标会话 '+reply.id);
  if(branch)return {session:created};
  const session={id:reply.id,key:type+':'+reply.id,type,mode:type,title:(extract?r.ask:data.question).slice(0,160),folder:cwd,date:Date.now(),group:type==='dsh'?'dsh':'other'};
  if(type==='codex'&&!items.has(session.key))items.set(session.key,session);
  return {advice:reply.text,results:Array(5).fill(''),session}
 }
 return {destinations,execute,baseline}
}