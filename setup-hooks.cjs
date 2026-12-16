'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{randomUUID}=require('node:crypto');
const marker='tarobird-dsh-registration';
// A quoted executable in the first position is a string in PowerShell.
// Use a verified space-free spelling when possible; otherwise use the call operator.
function codexExecutable(node){
 const simple=p=>/^[a-z]:[\\/][a-z0-9._~\\/-]+$/i.test(p);
 if(process.platform==='win32'&&!simple(node)){
  try{
   const short=require('node:child_process').execFileSync(require('./runtime.cjs').ps,
    ['-NoProfile','-NonInteractive','-Command',"(New-Object -ComObject Scripting.FileSystemObject).GetFile($env:BOARD_NODE).ShortPath"],
    {env:{...process.env,BOARD_NODE:node},windowsHide:true,timeout:5000,encoding:'utf8'}).trim();
   if(simple(short)&&fs.realpathSync.native(short).toLowerCase()===fs.realpathSync.native(node).toLowerCase())node=short
  }catch{}
 }
 return simple(node)?node.replaceAll('\\','/'):'& "'+node+'"'
}
function setup(provider,enabled,home=os.homedir(),node=process.execPath,plugin=__dirname){
 const file={agy:'.gemini/config/hooks.json',codex:'.codex/hooks.json',claude:'.claude/settings.json'}[provider];
 if(typeof file!=='string')throw Error('请选择 codex、claude 或 agy');
 const dest=path.join(home,file),folder=path.dirname(dest);
 const script=path.join(plugin,'register-hook.cjs');
 if(!path.isAbsolute(node)||!path.isAbsolute(script)||/["%\r\n\`$!&|<>^]/.test(node+script))throw Error('需要无特殊字符的绝对路径');
 const exe=provider==='codex'&&enabled?codexExecutable(node):'"'+node+'"';
 const command=exe+' "'+script+'" '+provider+' '+marker;
 const st=fs.lstatSync(dest,{throwIfNoEntry:false});
 if(st&&!st.isFile())throw Error('配置不是普通文件');
 if(!st&&!enabled)return false;
 const raw=st?fs.readFileSync(dest,'utf8'):'{}';
 const data=JSON.parse(raw.replace(/^\uFEFF/,''));
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('配置格式不兼容');
 const match=h=>h?.type==='command'&&typeof h.command==='string'&&h.command.endsWith('register-hook.cjs" '+provider+' '+marker);
 const hook={type:'command',command};
 if(provider==='agy'){
  if(data[marker]&&(!Array.isArray(data[marker].PreInvocation)||data[marker].PreInvocation.length!==1||!match(data[marker].PreInvocation[0])||Object.keys(data[marker]).length!==1))throw Error('同名配置冲突');
  if(!enabled&&!data[marker])return false;
  if(enabled)data[marker]={PreInvocation:[hook]};else delete data[marker]
 }else{
  if(!data.hooks&&!enabled)return false;
  data.hooks??={};
  if(typeof data.hooks!=='object'||Array.isArray(data.hooks))throw Error('hooks 配置不兼容');
  const list=data.hooks.UserPromptSubmit??[];
  if(!Array.isArray(list))throw Error('UserPromptSubmit 格式不兼容');
  const other=list.filter(e=>!(e?.hooks?.length===1&&match(e.hooks[0])));
  if(!enabled&&other.length===list.length)return false;
  if(enabled)other.push({hooks:[hook]});
  if(other.length)data.hooks.UserPromptSubmit=other;else delete data.hooks.UserPromptSubmit
 }
 const next=JSON.stringify(data,null,2)+'\n';
 if(raw===next)return false;
 fs.mkdirSync(folder,{recursive:true});
 if(st)fs.copyFileSync(dest,dest+'.before-board-'+randomUUID()+'.bak',fs.constants.COPYFILE_EXCL);
 const tmp=dest+'.'+randomUUID();
 fs.writeFileSync(tmp,next,{flag:'wx',mode:0o600});
 if(st?fs.readFileSync(dest,'utf8')!==raw:fs.existsSync(dest))throw Error('配置已变化，请重试');
 fs.renameSync(tmp,dest);return true
}
module.exports={setup};
if(require.main===module){
 try{
  const [provider,mode]=process.argv.slice(2);
  if(!['enable','disable'].includes(mode))throw Error('请选择 enable 或 disable');
  const plugin=path.join(os.homedir(),'.dsh/profiles/desktop/tarobird-packages/dsh-thread-board');
  if(mode==='enable'&&!fs.existsSync(path.join(plugin,'register-hook.cjs')))throw Error('请先安装新版 DSH 白板');
  const changed=setup(provider,mode==='enable',os.homedir(),require('./runtime.cjs').nodePath(),plugin);
  console.log(changed?'已更新。请重新打开对应客户端，核对插件信任提示。':'配置无需变化。')
 }catch{console.error('未完成。请先安装白板，检查 JSON 配置、路径与读写权限。');process.exitCode=1}
}
