import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {localPath} from './git.mjs';
import runtime from './runtime.cjs';
import fs from 'node:fs';
const canonical=p=>fs.realpathSync.native(localPath(p)).toLowerCase();
const same=(a,b)=>!!localPath(a)&&!!localPath(b)&&canonical(a)===canonical(b);
export function askCodex({exe,cwd,id,mode,text,signal,onCreated,timeout=300000,launch=spawn}){
 if(!exe||!localPath(cwd))throw Error('缺少 Codex 原生程序或本地项目目录');
 return new Promise((resolve,reject)=>{
  const flags=['apps','hooks','plugins','shell_tool','unified_exec','multi_agent'].flatMap(f=>['-c','features.'+f+'=false']);
  const child=launch(exe,[...flags,'-c','web_search="disabled"','-c','mcp_servers={}','app-server'],{cwd,windowsHide:true,shell:false,stdio:['pipe','pipe','ignore']});
  let threadId,turnId,seq=0,ended=false,bytes=0;
  const pending=new Map(),messages=new Map();
  function send(m){if(!ended)child.stdin.write(JSON.stringify(m)+'\n')}
  const rpc=(method,params)=>new Promise((res,rej)=>{
   pending.set(++seq,{res,rej,method});send({id:seq,method,params})
  });
  function finish(err,value){
   if(ended)return;
   if(err&&turnId)send({method:'turn/interrupt',id:++seq,params:{threadId,turnId}});
   ended=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);
   child.stdin.end();setTimeout(()=>runtime.stopTree(child),1200).unref();
   if(err)reject(Error(err+(threadId?' · 请核对 Codex '+threadId:'')));else resolve(value)
  }
  const cancel=()=>finish('已停止等待');
  const timer=setTimeout(()=>finish('Codex 超时，勿重复发送'),timeout);
  signal.addEventListener('abort',cancel,{once:true});
  child.on('error',()=>finish('无法启动 Codex'));
  child.stdin.on('error',()=>finish('Codex 连接已断开'));
  child.on('close',()=>finish('Codex 连接已关闭'));
  child.stdout.on('data',b=>{if((bytes+=b.length)>32*1024*1024)finish('Codex 事件过大')});
  createInterface({input:child.stdout}).on('line',line=>{
   if(ended)return;
   let m;try{m=JSON.parse(line)}catch{return finish('Codex 协议有误')}
   if(m.method&&m.id!=null){send({id:m.id,error:{code:-32601,message:'No tools or approvals'}});return}
   if(m.id!=null){
    const req=pending.get(m.id);if(!req)return;pending.delete(m.id);
    if(m.error)return req.rej(Error('Codex '+req.method+' 失败，请检查版本、登录及会话是否占用'));
    if(req.method==='turn/start')turnId=m.result?.turn?.id;
    req.res(m.result);return
   }
   const p=m.params;
   if(!threadId||!turnId||p?.threadId!==threadId)return;
   if(m.method==='item/completed'&&p.turnId===turnId&&p.item?.type==='agentMessage')messages.set(p.item.id,p.item);
   if(m.method!=='turn/completed'||p.turn?.id!==turnId)return;
   if(p.turn.status!=='completed'||p.turn.error)return finish('Codex 本轮未完成，请检查客户端');
   for(const item of p.turn.items||[])if(item.type==='agentMessage')messages.set(item.id,item);
   const content=[...messages.values()].filter(x=>!x.phase||x.phase==='final_answer').at(-1)?.text?.trim();
   if(!content)return finish('本轮没有最终文本');
   finish(null,{text:content,id:threadId,type:'codex'})
  });
  (async()=>{
   if(signal.aborted)return cancel();
   await rpc('initialize',{clientInfo:{name:'tarobird_board',version:'0.4.3'}});
   send({method:'initialized'});
   if(id){
    const r=await rpc('thread/read',{threadId:id,includeTurns:false});
    if(r.thread.id!==id||!same(r.thread.cwd,cwd)||r.thread.status?.type==='active')throw Error('Codex 会话忙碌或目录变化')
   }
   const params={cwd,approvalPolicy:'never',sandbox:'read-only',config:{web_search:'disabled'}};
   const result=await rpc(id?(mode==='fork'?'thread/fork':'thread/resume'):'thread/start',id?{...params,threadId:id,excludeTurns:true}:params);
   const t=result.thread;
   if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(t.id)||!same(t.cwd,cwd)||
     (id&&(mode==='fork'?(id===t.id||t.forkedFromId!==id):t.id!==id))||t.status?.type==='active'||
     result.approvalPolicy!=='never'||result.sandbox?.type!=='readOnly')throw Error('Codex 会话归属或只读权限无法验证，未发出问题');
   threadId=t.id;
   onCreated?.(threadId);
   await rpc('turn/start',{threadId,input:[{type:'text',text,text_elements:[]}],approvalPolicy:'never'});
   if(!turnId)throw Error('未收到 Codex 轮次标识')
  })().catch(e=>finish(e.message))
 })
}
