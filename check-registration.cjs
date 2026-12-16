'use strict';
// Inspect the installed configuration. Do not run any command from a hook file.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const runtime=require('./runtime.cjs');
const {inbox}=require('./inbox.cjs');
const marker='tarobird-dsh-registration';
function read(file){return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))}
function configured(file,provider,plugin){
 if(!fs.existsSync(file))return {status:'未配置'};
 let cfg;
 try{cfg=read(file)}catch{return {status:'配置文件格式异常'}}
 if(cfg.disableAllHooks||cfg.allowManagedHooksOnly)return {status:'客户端限制了用户钩子'};
 const groups=provider==='agy'?[{hooks:cfg[marker]?.PreInvocation}]:cfg.hooks?.UserPromptSubmit;
 if(!Array.isArray(groups))return {status:'未配置'};
 const hits=[];
 for(const [i,g] of groups.entries()){
  if(!Array.isArray(g?.hooks))continue;
  for(const [j,h] of g.hooks.entries()){
   if(h?.type!=='command'||typeof h.command!=='string'||!h.command.endsWith(' '+provider+' '+marker))continue;
   const m=/^(?:& )?(?:"([^"]+)"|([^\s"]+)) "([^"]+)"/.exec(h.command);
   if(!m||m[3]!==path.join(plugin,'register-hook.cjs')||!fs.existsSync(m[1]||m[2])||!fs.existsSync(m[3]))return {status:'插件路径或 Node 已失效，请重新安装'};
   if(provider==='codex'&&process.platform==='win32'&&h.command.startsWith('"'))return {status:'旧版 Windows 启动命令，请用 Commands.cmd 重新启用 Codex 并在 /hooks 审核'};
   hits.push(file+':user_prompt_submit:'+i+':'+j)
  }
 }
 if(hits.length!==1)return {status:hits.length?'存在重复的登记命令':'未配置'};
 return {status:'已配置',key:hits[0]}
}
function trust(data,key){
 const hits=data?.flatMap(row=>row.hooks||[]).filter(h=>h.source==='user'&&h.eventName==='userPromptSubmit'&&h.key.toLowerCase()===key.toLowerCase());
 if(hits?.length!==1)return '宿主未识别该命令';
 if(!hits[0].enabled)return '钩子未启用';
 switch(hits[0].trustStatus){
  case 'trusted':return '已信任';
  case 'untrusted':case 'modified':return '未信任。请在 Codex CLI 中运行 /hooks，核对白板命令后再使用';
  default:return '信任状态未知'
 }
}
async function inspectCodex(exe,key){
 if(!exe)return '找不到 Codex 应用服务';
 return new Promise(resolve=>{
  const child=spawn(exe,['app-server','--listen','stdio://'],{windowsHide:true,stdio:['pipe','pipe','ignore']});
  const lines=createInterface({input:child.stdout});
  let finished=false;
  const timer=setTimeout(()=>done('读取状态超时'),12000);
  function done(s){
   if(finished)return;
   finished=true;clearTimeout(timer);lines.close();child.stdin.end();
   if(child.exitCode==null)setTimeout(()=>{if(child.exitCode==null)child.kill()},1000).unref();
   resolve(s)
  }
  const failed=()=>done('无法读取信任状态');
  const send=(method,params,id)=>child.stdin.write(JSON.stringify({method,params,id})+'\n');
  child.once('error',failed);child.once('exit',failed);child.stdin.on('error',failed);
  lines.on('line',line=>{
   if(finished)return;
   try{
    const msg=JSON.parse(line);
    if(msg.error)return failed();
    if(msg.id===1){send('initialized',{});send('hooks/list',{cwds:[process.cwd()]},2)}
    if(msg.id===2)done(trust(msg.result.data,key))
   }catch{failed()}
  });
  send('initialize',{clientInfo:{name:'tarobird_hook_check',version:'0.6.0'},capabilities:{experimentalApi:true}},1)
 })
}
async function main(){
 const home=os.homedir(),plugin=path.join(home,'.dsh/profiles/desktop/tarobird-packages/dsh-thread-board');
 const apps=await runtime.apps();
 console.log('DSH 白板 · 本机登记检查');
 console.log('白板版本',fs.existsSync(path.join(plugin,'package.json'))?read(path.join(plugin,'package.json')).version:'未安装',apps.dsh?'DSH 运行中':'DSH 未运行');
 const pending=inbox();
 const queue=pending.list();
 const waiting=pending.pending().filter(r=>r.key.startsWith('claude-cli:')&&!queue.some(q=>q.nonce===r.nonce)).length;
 for(const [provider,file] of [['codex',path.join(process.env.CODEX_HOME||path.join(home,'.codex'),'hooks.json')],['claude',path.join(home,'.claude/settings.json')],['agy',path.join(home,'.gemini/config/hooks.json')]]){
  const r=configured(file,provider,plugin);
  const detail=r.key&&provider==='codex'?await inspectCodex(runtime.codexPath(apps.codex),r.key):'';
  const count=queue.filter(x=>x.key.startsWith(provider+':')).length;
  console.log(({codex:'Codex',claude:'Claude Desktop',agy:'Antigravity'})[provider],r.status,detail,'待确认',count)
 }
 if(waiting)console.log('Claude 等待唯一标识匹配',waiting);
 const d=require('./claude.cjs').desktop();
 console.log('Claude Desktop 本地会话',d.items.length,'原生关系',d.items.filter(x=>x.parentId).length);
 console.log('仅核对配置和本机状态。待确认包含快捷入口提交，不能证明消息已被拦截。')
}
module.exports={configured,trust,inspectCodex};
if(require.main===module)main().catch(()=>{console.error('检查未完成，请检查本地客户端和插件目录。');process.exitCode=1});
