import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';

const bounded=(s,n)=>typeof s==='string'&&s.length<=n;
import runtime from './runtime.cjs';
import shared from './shared.cjs';
export const validAnswer=a=>a&&bounded(a.advice,32000)&&Array.isArray(a.results)&&a.results.length===5&&a.results.every(t=>bounded(t,5000));
const targetKey=k=>typeof k==='string'&&/^(codex|dsh):[\w.:-]{1,180}$/.test(k);
const extraction=x=>x&&['fork','direct'].includes(x.mode)&&bounded(x.ask,4000)&&x.ask.trim();
export const validJob=j=>j&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(j.id)&&/^[0-9a-f]{64}$/.test(j.hash)&&
 (j.consent===undefined||typeof j.consent==='boolean')&&
 (j.kind==='branch'?['codex','dsh'].includes(j.target)&&bounded(j.cwd,4096)&&!!j.cwd&&bounded(j.ask,4000)&&!!j.ask.trim()&&(j.target!=='dsh'||j.consent===true):
 j.kind==='extract'?Number.isInteger(j.index)&&j.index>=0&&j.index<12&&!!extraction(j):
 (j.kind===undefined||j.kind==='research')&&(j.target===undefined||j.target==='agy'||(['codex','dsh'].includes(j.target)&&bounded(j.cwd,4096))));
export const validExtras=n=>(n.topic===undefined||bounded(n.topic,4000))&&(!n.targetKey||targetKey(n.targetKey))&&
 (!n.terminalId||/^[\da-f-]{36}$/i.test(n.terminalId))&&n.sources.every(s=>(
 !s.extraction||extraction(s.extraction)&&targetKey(s.extraction.key))&&(!s.returned||bounded(s.returned,16000)));
export function payload(card){
 const data=shared.material(card),{route,question,sources}=data;
 if(route.kind==='branch'){
  if(card.sources||!validJob(card.pendingJob)||!/^(codex|dsh|agy):[\w.:-]{1,180}$/.test(card.key))throw Error('分支参数无效');
  return data
 }
 const used=sources.filter(s=>s.text.trim());
 if(sources.length>12||sources.some(s=>s.text.length>16000))throw Error('最多 12 路，每路 16000 字');
 if(route.kind==='extract'){
  if(!targetKey(sources[route.index]?.key)||!extraction(route))throw Error('抽取参数无效')
 }else if(!question||question.length>4000||used.length<2||used.reduce((n,s)=>n+s.text.length,0)>24000)throw Error('请提供课题及至少两路材料，共不超过 24000 字');
 return data
}
export const fingerprint=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
export function parseOutput(raw){
 try{
  const events=raw.split(/\r?\n/).filter(x=>x.trim()).map(x=>JSON.parse(x)).filter(x=>x.event==='result');
  const r=events.length===1?events[0].result:null;
  if(!r||r.status!=='SUCCESS'||r.finished_reason||r.error||!bounded(r.response,32000)||!r.response.trim())throw Error();
  const id=events[0].conversation_id||r.conversation_id;
  return {advice:r.response.trim(),results:Array(5).fill(''),...(/^[\da-f-]{36}$/i.test(id)?{terminalId:id}:{})}
 }catch{throw Error('agy 未返回完整文本或超过 32000 字，请核对终端记录。')}
}
export function generate(data,signal,launch=spawn,timeout=300000){
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'dsh-synthesis-'));
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(systemroot|windir|userprofile|appdata|localappdata|homedrive|homepath|tmp|temp|lang|tz|programdata|programfiles|comspec)$/i.test(k)));
 env.Path=path.join(process.env.SystemRoot,'System32');
 const settings={agentMode:'',toolPermission:'strict',allowNonWorkspaceAccess:false,
  permissions:{allow:[],deny:['read_file(*)','write_file(*)','command(*)','unsandboxed(*)','read_url(*)','execute_url(*)','mcp(*)']}};
 return new Promise((resolve,reject)=>{
  const proc=launch(runtime.agyPath()||'__missing_agy__',['--input-format','stream-json','--output-format','stream-json',
    '--disable-slash-commands','--print-timeout','300s','--settings',JSON.stringify(settings)],
    {cwd,env,windowsHide:true,shell:false,stdio:['pipe','pipe','ignore']});
  const chunks=[];let size=0,failure;
  function stop(message){failure=message;runtime.stopTree(proc)}
  const cancel=()=>stop('白板插件已关闭');
  const timer=setTimeout(()=>stop('生成超时，请核对客户端记录。'),timeout);
  signal.addEventListener('abort',cancel,{once:true});
  proc.on('error',()=>{failure='无法启动 agy，请检查本机 CLI。'});
  proc.stdout.on('data',b=>{
   size+=b.length;
   if(size>4194304)return stop('模型返回过大，请精简材料。');
   chunks.push(b)
  });
  proc.stdin.on('error',()=>{failure='agy 输入失败，请检查 CLI。'});
  proc.on('close',code=>{
   clearTimeout(timer);signal.removeEventListener('abort',cancel);
   if(failure||code!==0)return reject(Error(failure||'agy 执行未完成，请检查登录、网络和额度后重试。'));
   try{resolve(parseOutput(Buffer.concat(chunks).toString('utf8'),data))}catch(e){reject(e)}
  });
  proc.stdin.end(JSON.stringify({event:'user',message:{content:shared.researchPrompt(data)}})+'\n')
 }).finally(()=>{try{fs.rmdirSync(cwd)}catch{}})
}
export function jobManager(store,runner=generate){
 const jobs=new Map(),controller=new AbortController();
 const fail=message=>({state:'failed',message});
 function action(m){
  const j=m.job;
  if(!validJob(j))return fail('任务标识无效');
  const found=jobs.get(j.id);
  if(found)return found.hash===j.hash?found.result:fail('材料已改变，请重新生成。');
  if(m.action==='synthesizeStatus')return {state:'missing',message:'服务已重启或任务过期，请核对客户端，避免重复发送。'};
  const r=store.load();
  if(r.rev!==m.rev)return fail('白板版本已变化，请重新打开。');
  const cards=r.data.boards.flatMap(b=>b.nodes).filter(n=>n.pendingJob?.id===j.id);
  if(cards.length!==1||cards[0].key!==m.key||cards[0].pendingJob.hash!==j.hash)return fail('没有找到已保存的任务。');
  let data;
  try{data=payload(cards[0])}catch{return fail('请检查问题与材料是否满足要求。')}
  if(fingerprint(data)!==j.hash)return fail('问题或材料已变更，请重新核对。');
  const entry={hash:j.hash,result:{state:'running'}};
  const busy=[...jobs.values()].some(x=>x.result.state==='running');
  jobs.set(j.id,entry);
  const finish=result=>{
   entry.result=result;
   entry.timer=setTimeout(()=>jobs.delete(j.id),1800000);
   entry.timer.unref?.()
  };
  if(busy)finish(fail('另一张卡正在生成，请稍后再试。'));
  else Promise.resolve().then(()=>runner(data,controller.signal)).then(answer=>finish({state:'ready',answer}),
    e=>finish(fail(e.message?.startsWith('E')?'无法完成生成，请检查本机环境。':String(e.message).slice(0,200))));
  return entry.result
 }
 return {action,dispose(){controller.abort();for(const j of jobs.values())clearTimeout(j.timer);jobs.clear()}}
}
